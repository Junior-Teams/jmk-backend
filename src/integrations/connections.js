import { config } from "../config.js";
import { decryptSecret, encryptSecret } from "../lib/crypto.js";
import { prisma } from "../lib/prisma.js";
import { httpError } from "../middlewares/error.js";
import { ProviderError } from "./http.js";
import { googleProvider } from "./providers/google.js";
import { metaProvider, toAdAccountId } from "./providers/meta.js";

export const PROVIDERS = { google: googleProvider, meta: metaProvider };

export function getProvider(id) {
  const provider = PROVIDERS[id];
  if (!provider) throw httpError(404, "Provider iklan tidak dikenal. Gunakan google atau meta.");
  return provider;
}

const mode = () => (config.integrations.mode === "live" ? "live" : "sandbox");

/** Connection fields that are safe to send to the frontend (never tokens). */
export function publicView(providerId, connection) {
  const provider = PROVIDERS[providerId];
  const missing = provider.missingConfig();
  return {
    provider: providerId,
    label: provider.label,
    oauthConfigured: missing.length === 0,
    missingConfig: missing,
    sandboxAvailable: provider.sandboxAvailable(),
    connected: Boolean(connection),
    status: connection?.status ?? "disconnected",
    mode: connection?.mode ?? mode(),
    credentialSource: connection?.credentialSource ?? null,
    externalUserName: connection?.externalUserName ?? null,
    account: connection?.accountId
      ? { id: connection.accountId, name: connection.accountName, currency: connection.currency, loginCustomerId: connection.loginCustomerId }
      : null,
    page: connection?.pageId ? { id: connection.pageId, name: connection.pageName } : null,
    scopes: connection?.scopes ? connection.scopes.split(" ") : [],
    tokenExpiresAt: connection?.tokenExpiresAt ?? null,
    lastError: connection?.lastError ?? null,
    lastCheckedAt: connection?.lastCheckedAt ?? null,
    connectedAt: connection?.connectedAt ?? null,
  };
}

export function findConnection(businessId, provider) {
  return prisma.adConnection.findUnique({ where: { businessId_provider: { businessId, provider } } });
}

export async function requireConnection(businessId, provider) {
  const connection = await findConnection(businessId, provider);
  if (!connection) throw httpError(404, `${PROVIDERS[provider].label} belum dihubungkan.`);
  return connection;
}

export async function saveOAuthConnection(businessId, providerId, tokens, profile = {}) {
  const existing = await findConnection(businessId, providerId);
  // Google omits the refresh token on re-consent sometimes; keep the one we have.
  const refreshTokenEnc = tokens.refreshToken ? encryptSecret(tokens.refreshToken) : existing?.refreshTokenEnc ?? null;
  if (providerId === "google" && !refreshTokenEnc) {
    throw new ProviderError("google", 400, "Google tidak mengirim refresh token. Cabut akses aplikasi di myaccount.google.com/permissions, lalu hubungkan ulang.");
  }

  const sameUser = existing?.credentialSource === "oauth" && existing.externalUserId && existing.externalUserId === profile.externalUserId;
  const data = {
    mode: mode(),
    credentialSource: "oauth",
    externalUserId: profile.externalUserId ?? null,
    externalUserName: profile.externalUserName ?? null,
    scopes: tokens.scopes?.join(" ") ?? null,
    accessTokenEnc: encryptSecret(tokens.accessToken),
    refreshTokenEnc,
    tokenExpiresAt: tokens.expiresAt ?? null,
    lastError: null,
    lastCheckedAt: new Date(),
    // A different login means the old account selection may not be reachable anymore.
    ...(sameUser ? { status: existing.accountId ? "active" : "needs_account" } : {
      status: "needs_account", accountId: null, accountName: null, currency: null, loginCustomerId: null, pageId: null, pageName: null,
    }),
  };

  forgetCachedToken(existing?.id);
  return prisma.adConnection.upsert({
    where: { businessId_provider: { businessId, provider: providerId } },
    create: { businessId, provider: providerId, connectedAt: new Date(), ...data },
    update: data,
  });
}

/** Connects the business to the team's sandbox credentials from env (no tokens stored). */
export async function saveSandboxConnection(businessId, providerId) {
  const provider = getProvider(providerId);
  if (!provider.sandboxAvailable()) {
    throw httpError(400, `Kredensial sandbox ${provider.label} belum diisi di .env backend.`);
  }
  const c = config.integrations[providerId];
  const base = {
    mode: "sandbox",
    credentialSource: "platform",
    status: "active",
    externalUserId: null,
    externalUserName: "Akun sandbox tim",
    scopes: null,
    accessTokenEnc: null,
    refreshTokenEnc: null,
    tokenExpiresAt: null,
    lastError: null,
  };
  const target = providerId === "google"
    ? { accountId: c.sandboxCustomerId, loginCustomerId: c.sandboxLoginCustomerId || null, pageId: null, pageName: null }
    : { accountId: toAdAccountId(c.sandboxAdAccountId), loginCustomerId: null, pageId: c.sandboxPageId || null, pageName: null };

  const existing = await findConnection(businessId, providerId);
  forgetCachedToken(existing?.id);
  const connection = await prisma.adConnection.upsert({
    where: { businessId_provider: { businessId, provider: providerId } },
    create: { businessId, provider: providerId, connectedAt: new Date(), ...base, ...target },
    update: { ...base, ...target },
  });

  // Fill in names and prove the credentials work before telling the user it's connected.
  return verifyConnection(connection, { refreshNames: true });
}

// Google access tokens live ~1h; cache them per connection instead of refreshing per call.
const tokenCache = new Map();

function forgetCachedToken(connectionId) {
  if (connectionId) tokenCache.delete(connectionId);
}

async function googleAccessToken(connection) {
  const cached = tokenCache.get(connection.id);
  if (cached && cached.expiresAt - 60_000 > Date.now()) return cached.accessToken;

  const refreshToken = connection.credentialSource === "platform"
    ? config.integrations.google.sandboxRefreshToken
    : decryptSecret(connection.refreshTokenEnc);
  if (!refreshToken) throw new ProviderError("google", 401, "Refresh token Google tidak ada. Hubungkan ulang akun.", { authExpired: true });

  const { accessToken, expiresAt } = await googleProvider.refreshAccessToken(refreshToken);
  tokenCache.set(connection.id, { accessToken, expiresAt: expiresAt.getTime() });
  return accessToken;
}

function metaAccessToken(connection) {
  if (connection.credentialSource === "platform") return config.integrations.meta.sandboxAccessToken;
  if (connection.tokenExpiresAt && connection.tokenExpiresAt.getTime() <= Date.now()) {
    throw new ProviderError("meta", 401, "Token Meta sudah kedaluwarsa (±60 hari). Hubungkan ulang akun.", { authExpired: true });
  }
  return decryptSecret(connection.accessTokenEnc);
}

/** Credentials for provider calls. `requireAccount` demands an ad account be selected. */
export async function getCredentials(connection, { requireAccount = true } = {}) {
  if (requireAccount && !connection.accountId) throw httpError(409, "Pilih akun iklan terlebih dahulu.");
  if (connection.provider === "google") {
    return {
      accessToken: await googleAccessToken(connection),
      customerId: connection.accountId,
      loginCustomerId: connection.loginCustomerId || undefined,
    };
  }
  return { accessToken: metaAccessToken(connection), adAccountId: connection.accountId, pageId: connection.pageId };
}

/**
 * Runs a provider call with this connection's credentials and records the
 * outcome, so an expired token flips the status the frontend shows.
 */
export async function withCredentials(connection, fn, options) {
  try {
    const result = await fn(await getCredentials(connection, options));
    if (connection.lastError || connection.status === "expired" || connection.status === "error") {
      await prisma.adConnection.update({
        where: { id: connection.id },
        data: { lastError: null, lastCheckedAt: new Date(), status: connection.accountId ? "active" : "needs_account" },
      });
    }
    return result;
  } catch (error) {
    if (error instanceof ProviderError) {
      forgetCachedToken(connection.id);
      await prisma.adConnection.update({
        where: { id: connection.id },
        data: { lastError: error.message, lastCheckedAt: new Date(), ...(error.authExpired ? { status: "expired" } : {}) },
      });
    }
    throw error;
  }
}

/** Test call against the selected account; optionally refreshes stored account/page names. */
export async function verifyConnection(connection, { refreshNames = false } = {}) {
  const provider = getProvider(connection.provider);
  const result = await withCredentials(connection, async (creds) => {
    const ping = await provider.ping(creds);
    if (!refreshNames) return { ping };

    if (connection.provider === "meta") {
      const [account, page] = await Promise.all([
        metaProvider.getAdAccount(creds, connection.accountId),
        connection.pageId ? metaProvider.getPage(creds, connection.pageId).catch(() => null) : null,
      ]);
      return { ping, names: { accountName: account.name ?? null, currency: account.currency ?? null, pageName: page?.name ?? null } };
    }
    const accounts = await googleProvider.listAccounts(creds).catch(() => []);
    const account = accounts.find((a) => a.id === connection.accountId);
    return { ping, names: { accountName: account?.name ?? `Akun ${connection.accountId}`, currency: account?.currency ?? null } };
  });

  const updated = await prisma.adConnection.update({
    where: { id: connection.id },
    data: { ...(result.names ?? {}), status: "active", lastError: null, lastCheckedAt: new Date() },
  });
  return { connection: updated, ping: result.ping };
}
