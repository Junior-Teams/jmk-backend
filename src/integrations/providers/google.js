import { config } from "../../config.js";
import { ProviderError, requestJson } from "../http.js";

const PROVIDER = "google";
const SCOPE = "https://www.googleapis.com/auth/adwords";
const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";

const cfg = () => config.integrations.google;
const apiBase = () => `https://googleads.googleapis.com/${cfg().apiVersion}`;

export const googleProvider = {
  id: PROVIDER,
  label: "Google Ads",

  missingConfig() {
    const c = cfg();
    return [
      ["GOOGLE_ADS_CLIENT_ID", c.clientId],
      ["GOOGLE_ADS_CLIENT_SECRET", c.clientSecret],
      ["GOOGLE_ADS_REDIRECT_URI", c.redirectUri],
    ].filter(([, value]) => !value).map(([name]) => name);
  },

  sandboxAvailable() {
    const c = cfg();
    return Boolean(c.clientId && c.clientSecret && c.sandboxRefreshToken && c.sandboxCustomerId);
  },

  buildAuthUrl(state) {
    const c = cfg();
    const params = new URLSearchParams({
      client_id: c.clientId,
      redirect_uri: c.redirectUri,
      response_type: "code",
      // openid + email identify which Google login the connection belongs to.
      scope: [SCOPE, "openid", "email"].join(" "),
      // offline + consent: Google only returns a refresh token on these.
      access_type: "offline",
      prompt: "consent",
      include_granted_scopes: "true",
      state,
    });
    return `${AUTH_URL}?${params}`;
  },

  /** Exchanges the OAuth code; returns tokens normalized for storage. */
  async exchangeCode(code) {
    const c = cfg();
    const token = await requestJson(PROVIDER, TOKEN_URL, {
      method: "POST",
      form: { code, client_id: c.clientId, client_secret: c.clientSecret, redirect_uri: c.redirectUri, grant_type: "authorization_code" },
      parseError: parseOAuthError,
      retries: 0,
    });
    const scopes = String(token.scope || "").split(" ").filter(Boolean);
    if (!scopes.includes(SCOPE)) {
      throw new ProviderError(PROVIDER, 400, "Izin mengelola Google Ads tidak diberikan. Centang izin Google Ads saat login.");
    }
    // The id_token comes straight from Google's token endpoint over TLS, so its
    // claims can be read without re-verifying the signature.
    const claims = decodeJwtPayload(token.id_token);
    return {
      accessToken: token.access_token,
      refreshToken: token.refresh_token || null,
      expiresAt: new Date(Date.now() + (token.expires_in ?? 3600) * 1000),
      scopes,
      profile: { externalUserId: claims?.sub ?? null, externalUserName: claims?.email ?? null },
    };
  },

  async refreshAccessToken(refreshToken) {
    const c = cfg();
    const token = await requestJson(PROVIDER, TOKEN_URL, {
      method: "POST",
      form: { refresh_token: refreshToken, client_id: c.clientId, client_secret: c.clientSecret, grant_type: "refresh_token" },
      parseError: parseOAuthError,
    });
    return { accessToken: token.access_token, expiresAt: new Date(Date.now() + (token.expires_in ?? 3600) * 1000) };
  },

  async revoke(refreshToken) {
    await requestJson(PROVIDER, REVOKE_URL, { method: "POST", form: { token: refreshToken }, retries: 0, parseError: parseOAuthError });
  },

  /** Lists non-manager ad accounts the user can reach, directly or through a manager. */
  async listAccounts({ accessToken }) {
    const accessible = await requestJson(PROVIDER, `${apiBase()}/customers:listAccessibleCustomers`, {
      headers: adsHeaders(accessToken),
      parseError: parseAdsError,
    });
    const rootIds = (accessible.resourceNames ?? []).map((name) => name.split("/")[1]).filter(Boolean);

    const accounts = new Map();
    for (const rootId of rootIds) {
      let rows;
      try {
        rows = await search({ accessToken, customerId: rootId, loginCustomerId: rootId }, CUSTOMER_CLIENT_QUERY);
      } catch (error) {
        // Disabled or unreachable roots are skipped instead of failing the whole list.
        if (error instanceof ProviderError && !error.authExpired) continue;
        throw error;
      }
      for (const { customerClient: client } of rows) {
        if (!client || client.manager || accounts.has(String(client.id))) continue;
        accounts.set(String(client.id), {
          id: String(client.id),
          name: client.descriptiveName || `Akun ${client.id}`,
          currency: client.currencyCode || null,
          testAccount: Boolean(client.testAccount),
          status: client.status || null,
          loginCustomerId: rootId === String(client.id) ? null : rootId,
        });
      }
    }
    return [...accounts.values()];
  },

  /** Cheap read used by the connection test endpoint. */
  async ping({ accessToken, customerId, loginCustomerId }) {
    const rows = await search({ accessToken, customerId, loginCustomerId }, "SELECT campaign.id, campaign.name, campaign.status FROM campaign LIMIT 5");
    return { campaigns: rows.map(({ campaign }) => ({ id: String(campaign.id), name: campaign.name, status: campaign.status })) };
  },
};

const CUSTOMER_CLIENT_QUERY = `
  SELECT customer_client.id, customer_client.descriptive_name, customer_client.currency_code,
         customer_client.manager, customer_client.test_account, customer_client.status, customer_client.level
  FROM customer_client
  WHERE customer_client.level <= 1`;

function decodeJwtPayload(idToken) {
  try {
    return JSON.parse(Buffer.from(String(idToken).split(".")[1], "base64url").toString("utf8"));
  } catch {
    return null;
  }
}

// No developer-token header: it is ignored since the 2026 sunset and will be rejected in a later version.
function adsHeaders(accessToken, loginCustomerId) {
  const headers = { authorization: `Bearer ${accessToken}` };
  if (loginCustomerId) headers["login-customer-id"] = loginCustomerId;
  return headers;
}

export async function search({ accessToken, customerId, loginCustomerId }, query) {
  const rows = [];
  let pageToken;
  do {
    const page = await requestJson(PROVIDER, `${apiBase()}/customers/${customerId}/googleAds:search`, {
      method: "POST",
      headers: adsHeaders(accessToken, loginCustomerId),
      body: pageToken ? { query, pageToken } : { query },
      parseError: parseAdsError,
    });
    rows.push(...(page.results ?? []));
    pageToken = page.nextPageToken;
  } while (pageToken);
  return rows;
}

function parseOAuthError(status, body) {
  const code = body?.error;
  if (code === "invalid_grant") {
    return new ProviderError(PROVIDER, 401, "Akses Google Ads kedaluwarsa atau dicabut. Hubungkan ulang akun.", { code, authExpired: true });
  }
  if (code === "redirect_uri_mismatch") {
    return new ProviderError(PROVIDER, 500, "GOOGLE_ADS_REDIRECT_URI tidak sama dengan yang terdaftar di Google Cloud Console.", { code });
  }
  return new ProviderError(PROVIDER, status >= 500 ? 502 : 400, body?.error_description || "Gagal mendapatkan token Google.", { code });
}

function parseAdsError(status, body) {
  const error = body?.error ?? (Array.isArray(body) ? body[0]?.error : undefined);
  const detail = error?.details?.find?.((d) => Array.isArray(d.errors))?.errors?.[0];
  const reason = detail ? Object.values(detail.errorCode ?? {})[0] : error?.status;
  const message = detail?.message || error?.message || `Google Ads API mengembalikan HTTP ${status}.`;

  if (status === 401 || reason === "UNAUTHENTICATED") {
    return new ProviderError(PROVIDER, 401, "Akses Google Ads tidak valid. Hubungkan ulang akun.", { code: reason, authExpired: true });
  }
  if (reason === "DEVELOPER_TOKEN_NOT_APPROVED" || reason === "DEVELOPER_TOKEN_PROHIBITED") {
    return new ProviderError(PROVIDER, 403, "Project Google Cloud ini hanya punya akses Test: pakai akun test Google Ads, atau ajukan akses Explorer di halaman Google Ads API Overview.", { code: reason });
  }
  if (reason === "USER_PERMISSION_DENIED") {
    return new ProviderError(PROVIDER, 403, "Akun Google ini tidak punya akses ke akun iklan tersebut (cek login-customer-id).", { code: reason });
  }
  return new ProviderError(PROVIDER, status >= 500 ? 502 : 400, message, { code: reason, detail: error });
}
