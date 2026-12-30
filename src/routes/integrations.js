import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { config } from "../config.js";
import { encryptSecret } from "../lib/crypto.js";
import { prisma } from "../lib/prisma.js";
import { requireAuth } from "../middlewares/auth.js";
import { httpError } from "../middlewares/error.js";
import {
  PROVIDERS,
  findConnection,
  getProvider,
  publicView,
  requireConnection,
  saveOAuthConnection,
  saveSandboxConnection,
  verifyConnection,
  withCredentials,
} from "../integrations/connections.js";
import { ProviderError } from "../integrations/http.js";
import { metaProvider } from "../integrations/providers/meta.js";
import { consumeState, signState } from "../integrations/state.js";

const router = Router();

const oauthLimiter = rateLimit({
  windowMs: 60_000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: "Terlalu banyak percobaan menghubungkan akun. Coba lagi sebentar lagi." },
});

const selectSchema = z.object({
  accountId: z.string().trim().min(1).max(64),
  pageId: z.string().trim().regex(/^\d+$/, "pageId tidak valid.").max(64).optional(),
});

function providerParam(req) {
  getProvider(req.params.provider);
  return req.params.provider;
}

/** Picks the only account (or the team sandbox account) so most users skip the picker. */
function pickDefaults(providerId, { accounts, pages = [] }) {
  const account = providerId === "meta" ? accounts.find((a) => a.sandbox) ?? (accounts.length === 1 ? accounts[0] : null) : accounts.length === 1 ? accounts[0] : null;
  const sandboxPage = pages.find((p) => p.id === config.integrations.meta.sandboxPageId);
  const page = sandboxPage ?? (pages.length === 1 ? pages[0] : null);
  return { account, page };
}

async function listAccounts(connection) {
  const provider = getProvider(connection.provider);
  const result = await withCredentials(connection, (creds) => provider.listAccounts(creds), { requireAccount: false });
  return Array.isArray(result) ? { accounts: result, pages: [] } : result;
}

function accountFields(providerId, account, page) {
  return {
    accountId: account.id,
    accountName: account.name,
    currency: account.currency,
    loginCustomerId: providerId === "google" ? account.loginCustomerId : null,
    ...(providerId === "meta" ? { pageId: page?.id ?? null, pageName: page?.name ?? null } : {}),
    status: "active",
  };
}

// GET /api/integrations — status of every provider for the signed-in business.
router.get("/", requireAuth, async (req, res) => {
  const connections = await prisma.adConnection.findMany({ where: { businessId: req.user.businessId } });
  const byProvider = Object.fromEntries(connections.map((c) => [c.provider, c]));
  return res.json({ ok: true, mode: config.integrations.mode, integrations: Object.keys(PROVIDERS).map((id) => publicView(id, byProvider[id])) });
});

// GET /api/integrations/:provider/connect — returns the OAuth URL; the frontend redirects to it.
router.get("/:provider/connect", oauthLimiter, requireAuth, async (req, res) => {
  const providerId = providerParam(req);
  const provider = PROVIDERS[providerId];
  const missing = provider.missingConfig();
  if (missing.length) throw httpError(503, `${provider.label} belum dikonfigurasi di backend: ${missing.join(", ")}.`);
  encryptSecret("check"); // fail before the user leaves the app if the encryption key is wrong

  const state = signState({ businessId: req.user.businessId, userId: req.user.userId, provider: providerId });
  return res.json({ ok: true, url: provider.buildAuthUrl(state) });
});

// GET /api/integrations/:provider/callback — Google/Meta redirect here; we redirect back to the frontend.
router.get("/:provider/callback", oauthLimiter, async (req, res) => {
  const providerId = req.params.provider;
  const back = (params) => {
    const url = new URL(config.integrations.frontendPath, config.integrations.frontendUrl);
    url.search = new URLSearchParams({ provider: providerId, ...params }).toString();
    return res.redirect(302, url.toString());
  };

  try {
    const provider = getProvider(providerId);
    const { state, code, error: oauthError } = req.query;
    if (typeof state !== "string") throw httpError(400, "Parameter state tidak ada.");
    const claims = consumeState(state, providerId);

    if (oauthError) return back({ status: "cancelled" });
    if (typeof code !== "string" || !code) throw httpError(400, "Kode otorisasi tidak ada.");

    const business = await prisma.businessProfile.findUnique({ where: { id: claims.businessId }, select: { id: true } });
    if (!business) throw httpError(404, "Profil usaha tidak ditemukan.");

    const tokens = await provider.exchangeCode(code);
    const profile = providerId === "meta"
      ? await metaProvider.me(tokens).then((me) => ({ externalUserId: me.id, externalUserName: me.name })).catch(() => ({}))
      : tokens.profile;

    let connection = await saveOAuthConnection(business.id, providerId, tokens, profile);

    if (!connection.accountId) {
      try {
        const { account, page } = pickDefaults(providerId, await listAccounts(connection));
        if (account) connection = await prisma.adConnection.update({ where: { id: connection.id }, data: accountFields(providerId, account, page) });
      } catch (error) {
        // The connection is saved; the user can still pick an account manually.
        console.warn(`[integrations] ${providerId} auto-select gagal: ${error.message}`);
      }
    }

    return back({ status: connection.status === "active" ? "connected" : "needs_account" });
  } catch (error) {
    const safe = error instanceof ProviderError || (error?.status && error.status < 500);
    console.warn(`[integrations] ${providerId} callback gagal: ${error.message}`);
    return back({ status: "error", message: safe ? error.message : "Gagal menghubungkan akun iklan." });
  }
});

// GET /api/integrations/:provider/accounts — ad accounts (and Meta Pages) the connection can use.
router.get("/:provider/accounts", requireAuth, async (req, res) => {
  const connection = await requireConnection(req.user.businessId, providerParam(req));
  return res.json({ ok: true, ...(await listAccounts(connection)) });
});

// PUT /api/integrations/:provider — choose which ad account (and Meta Page) to use.
router.put("/:provider", requireAuth, async (req, res) => {
  const providerId = providerParam(req);
  const parsed = selectSchema.safeParse(req.body);
  if (!parsed.success) throw httpError(400, parsed.error.issues[0].message);

  const connection = await requireConnection(req.user.businessId, providerId);
  const { accounts, pages } = await listAccounts(connection);
  const wanted = providerId === "google" ? parsed.data.accountId.replace(/\D/g, "") : parsed.data.accountId;
  const account = accounts.find((a) => a.id === wanted || a.id === `act_${wanted}`);
  if (!account) throw httpError(400, "Akun iklan itu tidak bisa diakses oleh koneksi ini.");

  let page = null;
  if (providerId === "meta" && parsed.data.pageId) {
    page = pages.find((p) => p.id === parsed.data.pageId) ?? null;
    if (!page && parsed.data.pageId === config.integrations.meta.sandboxPageId) page = { id: parsed.data.pageId, name: null };
    if (!page) throw httpError(400, "Halaman Facebook itu tidak bisa diakses oleh koneksi ini.");
  }

  const updated = await prisma.adConnection.update({ where: { id: connection.id }, data: accountFields(providerId, account, page) });
  return res.json({ ok: true, integration: publicView(providerId, updated) });
});

// POST /api/integrations/:provider/sandbox — connect to the team's sandbox account (for demo/juri accounts).
router.post("/:provider/sandbox", requireAuth, async (req, res) => {
  const providerId = providerParam(req);
  const { connection, ping } = await saveSandboxConnection(req.user.businessId, providerId);
  return res.json({ ok: true, integration: publicView(providerId, connection), ping });
});

// POST /api/integrations/:provider/test — read-only call proving the credentials and account work.
router.post("/:provider/test", requireAuth, async (req, res) => {
  const providerId = providerParam(req);
  const connection = await requireConnection(req.user.businessId, providerId);
  const { connection: updated, ping } = await verifyConnection(connection);
  return res.json({ ok: true, integration: publicView(providerId, updated), ping });
});

// DELETE /api/integrations/:provider?revoke=true — forget tokens; optionally revoke access at the provider.
router.delete("/:provider", requireAuth, async (req, res) => {
  const providerId = providerParam(req);
  const connection = await findConnection(req.user.businessId, providerId);
  if (!connection) return res.json({ ok: true });

  let revoked = false;
  if (req.query.revoke === "true" && connection.credentialSource === "oauth") {
    try {
      await withCredentials(connection, (creds) =>
        providerId === "google" ? PROVIDERS.google.revoke(creds.accessToken) : PROVIDERS.meta.revoke(creds.accessToken),
      { requireAccount: false });
      revoked = true;
    } catch (error) {
      console.warn(`[integrations] ${providerId} revoke gagal: ${error.message}`);
    }
  }

  await prisma.adConnection.delete({ where: { id: connection.id } });
  return res.json({ ok: true, revoked });
});

export default router;
