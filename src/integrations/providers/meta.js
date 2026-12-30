import { createHmac } from "node:crypto";
import { config } from "../../config.js";
import { ProviderError, requestJson } from "../http.js";

const PROVIDER = "meta";
export const META_SCOPES = ["ads_management", "ads_read", "business_management", "pages_show_list"];
const REQUIRED_SCOPES = ["ads_management", "ads_read"];

const cfg = () => config.integrations.meta;
const graph = (path) => `https://graph.facebook.com/${cfg().graphVersion}${path}`;

/** Ensures the `act_` prefix the Marketing API expects. */
export const toAdAccountId = (id) => (String(id).startsWith("act_") ? String(id) : `act_${id}`);

export const metaProvider = {
  id: PROVIDER,
  label: "Meta Ads",

  missingConfig() {
    const c = cfg();
    return [
      ["META_APP_ID", c.appId],
      ["META_APP_SECRET", c.appSecret],
      ["META_REDIRECT_URI", c.redirectUri],
    ].filter(([, value]) => !value).map(([name]) => name);
  },

  sandboxAvailable() {
    const c = cfg();
    return Boolean(c.appSecret && c.sandboxAccessToken && c.sandboxAdAccountId);
  },

  buildAuthUrl(state) {
    const c = cfg();
    const params = new URLSearchParams({ client_id: c.appId, redirect_uri: c.redirectUri, response_type: "code", state });
    // Business apps use Facebook Login for Business, where the configuration's
    // permissions replace `scope`; plain `scope` is kept for consumer-type apps.
    if (c.loginConfigId) params.set("config_id", c.loginConfigId);
    else params.set("scope", META_SCOPES.join(","));
    return `https://www.facebook.com/${c.graphVersion}/dialog/oauth?${params}`;
  },

  /** Code → short-lived token → long-lived token (~60 days), plus granted scopes. */
  async exchangeCode(code) {
    const c = cfg();
    const short = await requestJson(PROVIDER, `${graph("/oauth/access_token")}?${new URLSearchParams({
      client_id: c.appId, client_secret: c.appSecret, redirect_uri: c.redirectUri, code,
    })}`, { parseError, retries: 0 });

    const long = await requestJson(PROVIDER, `${graph("/oauth/access_token")}?${new URLSearchParams({
      grant_type: "fb_exchange_token", client_id: c.appId, client_secret: c.appSecret, fb_exchange_token: short.access_token,
    })}`, { parseError });

    const accessToken = long.access_token || short.access_token;
    const scopes = await grantedScopes(accessToken);
    const missing = REQUIRED_SCOPES.filter((scope) => !scopes.includes(scope));
    if (missing.length) {
      throw new ProviderError(PROVIDER, 400, `Izin ${missing.join(", ")} tidak diberikan. Izinkan akses iklan saat login Facebook.`);
    }

    const expiresIn = long.expires_in ?? short.expires_in;
    return {
      accessToken,
      refreshToken: null,
      expiresAt: expiresIn ? new Date(Date.now() + expiresIn * 1000) : null,
      scopes,
    };
  },

  async me({ accessToken }) {
    return call(accessToken, "/me", { fields: "id,name" });
  },

  async revoke(accessToken) {
    await call(accessToken, "/me/permissions", {}, "DELETE");
  },

  /** Ad accounts and Pages the user can manage; the team sandbox account is added when reachable. */
  async listAccounts({ accessToken }) {
    const [accounts, pages] = await Promise.all([
      paginate(accessToken, "/me/adaccounts", { fields: "id,account_id,name,currency,account_status", limit: "100" }),
      paginate(accessToken, "/me/accounts", { fields: "id,name", limit: "100" }).catch(() => []),
    ]);

    const list = accounts.map((a) => ({
      id: toAdAccountId(a.account_id ?? a.id),
      name: a.name || toAdAccountId(a.account_id ?? a.id),
      currency: a.currency || null,
      status: a.account_status ?? null,
      sandbox: false,
    }));

    const sandboxId = cfg().sandboxAdAccountId && toAdAccountId(cfg().sandboxAdAccountId);
    const listed = list.find((a) => a.id === sandboxId);
    if (listed) listed.sandbox = true;
    else if (sandboxId) {
      const sandbox = await call(accessToken, `/${sandboxId}`, { fields: "id,name,currency,account_status" }).catch(() => null);
      if (sandbox) list.push({ id: sandboxId, name: sandbox.name || "Sandbox", currency: sandbox.currency || null, status: sandbox.account_status ?? null, sandbox: true });
    }

    return { accounts: list, pages: pages.map((p) => ({ id: String(p.id), name: p.name })) };
  },

  async getAdAccount({ accessToken }, adAccountId) {
    return call(accessToken, `/${toAdAccountId(adAccountId)}`, { fields: "id,name,currency,account_status" });
  },

  async getPage({ accessToken }, pageId) {
    return call(accessToken, `/${pageId}`, { fields: "id,name" });
  },

  async ping({ accessToken, adAccountId }) {
    const result = await call(accessToken, `/${toAdAccountId(adAccountId)}/campaigns`, { fields: "id,name,status", limit: "5" });
    return { campaigns: (result.data ?? []).map((c) => ({ id: c.id, name: c.name, status: c.status })) };
  },
};

/** Graph call with appsecret_proof, which Meta recommends for every server-side call. */
export async function call(accessToken, path, params = {}, method = "GET") {
  const query = new URLSearchParams({ ...params, access_token: accessToken, appsecret_proof: appSecretProof(accessToken) });
  return requestJson(PROVIDER, `${graph(path)}?${query}`, { method, parseError });
}

async function paginate(accessToken, path, params, maxPages = 5) {
  const items = [];
  let page = await call(accessToken, path, params);
  for (let i = 0; i < maxPages; i++) {
    items.push(...(page.data ?? []));
    const next = page.paging?.next;
    if (!next) break;
    page = await requestJson(PROVIDER, next, { parseError });
  }
  return items;
}

async function grantedScopes(accessToken) {
  const result = await call(accessToken, "/me/permissions");
  return (result.data ?? []).filter((p) => p.status === "granted").map((p) => p.permission);
}

function appSecretProof(accessToken) {
  return createHmac("sha256", cfg().appSecret).update(accessToken).digest("hex");
}

function parseError(status, body) {
  const error = body?.error ?? {};
  const message = error.error_user_msg || error.message || `Meta API mengembalikan HTTP ${status}.`;
  // 190 = invalid/expired token, 102 = session expired.
  if (error.code === 190 || error.code === 102) {
    return new ProviderError(PROVIDER, 401, "Akses Meta kedaluwarsa atau dicabut. Hubungkan ulang akun.", { code: error.code, authExpired: true });
  }
  if (error.code === 10 || error.code === 200 || (error.code >= 200 && error.code < 300)) {
    return new ProviderError(PROVIDER, 403, `Izin Meta tidak cukup: ${message}`, { code: error.code });
  }
  if (error.code === 4 || error.code === 17 || error.code === 32 || error.code === 613) {
    return new ProviderError(PROVIDER, 429, "Batas panggilan Meta API tercapai. Coba lagi beberapa menit lagi.", { code: error.code });
  }
  return new ProviderError(PROVIDER, status >= 500 ? 502 : 400, message, { code: error.code, detail: error });
}
