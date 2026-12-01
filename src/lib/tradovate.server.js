const HOSTS = {
  demo: "https://demo.tradovateapi.com/v1",
  live: "https://live.tradovateapi.com/v1",
};

const REQUEST_TIMEOUT_MS = 10000;
const TOKEN_REFRESH_BUFFER_MS = 60 * 1000;
const DEFAULT_TOKEN_TTL_MS = 25 * 60 * 1000;
const RETRYABLE_STATUSES = new Set([429, 500, 502, 503, 504]);

const tokenCache = new Map();

export const ENVIRONMENTS = ["demo", "live"];

export function clearTokenCache() {
  tokenCache.clear();
}

export function readCredentials(settings = {}) {
  const name = settings.tv_username || "";
  return {
    name,
    password: settings.tv_password || "",
    cid: settings.tv_cid || "",
    sec: settings.tv_sec || "",
    deviceId: name ? `paperdesk-${name}` : "paperdesk-trading-lab",
  };
}

export function missingCredentials(settings = {}) {
  const c = readCredentials(settings);
  const missing = [];
  if (!c.name) missing.push("username");
  if (!c.password) missing.push("password");
  if (!c.cid) missing.push("API key (CID)");
  if (!c.sec) missing.push("API secret");
  return missing;
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function call(env, path, { method = "GET", body, token, retries } = {}) {
  const base = HOSTS[env] ?? HOSTS.demo;
  // Never retry non-idempotent POST order writes automatically.
  const maxAttempts = retries ?? (method === "GET" ? 3 : 1);
  let lastError = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await fetch(`${base}${path}`, {
        method,
        headers: {
          "content-type": "application/json",
          accept: "application/json",
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });

      const text = await res.text();
      let data = null;
      if (text) {
        try {
          data = JSON.parse(text);
        } catch {
          data = text;
        }
      }

      if (!res.ok) {
        const message =
          (data && typeof data === "object" && (data.errorText || data.message)) ||
          (typeof data === "string" && data) ||
          `Tradovate returned HTTP ${res.status}`;
        const err = Object.assign(new Error(String(message)), { status: res.status });
        if (attempt < maxAttempts && RETRYABLE_STATUSES.has(res.status)) {
          lastError = err;
          await delay(attempt * 300);
          continue;
        }
        throw err;
      }

      if (data && typeof data === "object" && data.errorText) {
        throw new Error(String(data.errorText));
      }
      return data;
    } catch (error) {
      if (attempt < maxAttempts && !error?.status) {
        lastError = error;
        await delay(attempt * 300);
        continue;
      }
      throw error;
    }
  }

  throw lastError ?? new Error("Tradovate request failed");
}

function cacheKey(env, c) {
  return `${env}:${c.name}:${c.cid}`;
}

export async function authenticate(env, settings, { forceRefresh = false } = {}) {
  const missing = missingCredentials(settings);
  if (missing.length) {
    throw Object.assign(new Error(`Missing Tradovate credentials: ${missing.join(", ")}`), {
      code: "MISSING_CREDENTIALS",
      missing,
    });
  }
  const c = readCredentials(settings);
  const key = cacheKey(env, c);
  const cached = tokenCache.get(key);
  if (!forceRefresh && cached && cached.expiresAt > Date.now() + TOKEN_REFRESH_BUFFER_MS) {
    return cached.token;
  }

  const data = await call(env, "/auth/accesstokenrequest", {
    method: "POST",
    retries: 1,
    body: {
      name: c.name,
      password: c.password,
      appId: "paperdesk-trading-lab",
      appVersion: "1.0",
      cid: c.cid,
      sec: c.sec,
      deviceId: c.deviceId,
    },
  });
  if (!data?.accessToken) throw new Error("Tradovate did not return an access token");

  const parsedExpiry = data.expirationTime ? Date.parse(data.expirationTime) : NaN;
  const expiresAt = Number.isFinite(parsedExpiry) ? parsedExpiry : Date.now() + DEFAULT_TOKEN_TTL_MS;
  tokenCache.set(key, { token: data.accessToken, expiresAt });
  return data.accessToken;
}

export async function listAccounts(env, token) {
  return (await call(env, "/account/list", { token })) ?? [];
}

export async function listPositions(env, token) {
  return (await call(env, "/position/list", { token })) ?? [];
}

export async function listFills(env, token) {
  return (await call(env, "/fill/list", { token })) ?? [];
}

export async function listOrders(env, token) {
  return (await call(env, "/order/list", { token })) ?? [];
}

export async function cashSnapshot(env, token, accountId) {
  return call(env, `/cashBalance/getcashbalancesnapshot?accountId=${encodeURIComponent(accountId)}`, { token });
}

export async function contractItem(env, token, contractId) {
  return call(env, `/contract/item?id=${encodeURIComponent(contractId)}`, { token });
}

export async function resolveContract(env, token, root, override) {
  if (override) {
    const found = await call(env, `/contract/find?name=${encodeURIComponent(override)}`, { token });
    if (!found?.id) throw new Error(`Contract ${override} was not found on Tradovate`);
    return found;
  }
  const suggestions = await call(env, `/contract/suggest?t=${encodeURIComponent(root)}&l=20`, { token });
  const list = Array.isArray(suggestions) ? suggestions : [];
  const details = [];
  for (const item of list.slice(0, 8)) {
    if (!item?.name || !String(item.name).startsWith(root)) continue;
    const full = await contractItem(env, token, item.id);
    if (full?.id && full.expirationDate && new Date(full.expirationDate) > new Date()) details.push(full);
  }
  details.sort((a, b) => new Date(a.expirationDate) - new Date(b.expirationDate));
  if (!details.length) throw new Error(`No active ${root} contract found on Tradovate`);
  return details[0];
}

export function buildBracketPayload({
  accountSpec,
  accountId,
  symbol,
  action,
  exitAction,
  qty,
  stopPrice,
  targetPrice,
}) {
  return {
    accountSpec: String(accountSpec),
    accountId: Number(accountId),
    action,
    symbol: String(symbol),
    orderType: "Market",
    orderQty: Number(qty),
    timeInForce: "Day",
    isAutomated: true,
    bracket1: {
      action: exitAction,
      orderType: "Limit",
      price: Number(targetPrice),
    },
    bracket2: {
      action: exitAction,
      orderType: "Stop",
      stopPrice: Number(stopPrice),
    },
  };
}

// Places an atomic OSO entry order with OCO Take-Profit (bracket1) and Stop-Loss (bracket2).
export async function placeBracketOrder(env, token, params) {
  return call(env, "/order/placeoso", {
    method: "POST",
    token,
    body: buildBracketPayload(params),
  });
}

export async function cancelOrder(env, token, orderId) {
  if (!orderId) return null;
  return call(env, "/order/cancelorder", {
    method: "POST",
    token,
    body: { orderId: Number(orderId), isAutomated: true },
  });
}

export async function liquidatePosition(env, token, { accountId, contractId }) {
  return call(env, "/order/liquidateposition", {
    method: "POST",
    token,
    body: { accountId: Number(accountId), contractId: Number(contractId), isAutomated: true },
  });
}

// Compute volume-weighted average fill price for a list of Tradovate Fill records.
function vwapFill(fills) {
  let totalQty = 0;
  let totalNotional = 0;
  let latestTimestamp = null;
  for (const fill of fills) {
    const qty = Number(fill?.qty) || 0;
    const price = Number(fill?.price);
    if (qty <= 0 || !Number.isFinite(price)) continue;
    totalQty += qty;
    totalNotional += qty * price;
    if (fill.timestamp && (!latestTimestamp || fill.timestamp > latestTimestamp)) {
      latestTimestamp = fill.timestamp;
    }
  }
  if (!totalQty) return null;
  return { price: totalNotional / totalQty, qty: totalQty, timestamp: latestTimestamp };
}

export function findFillForOrder(fills, orderId) {
  if (!orderId || !Array.isArray(fills)) return null;
  const matching = fills.filter((f) => String(f.orderId) === String(orderId));
  return vwapFill(matching);
}

export function findExitFill(fills, trade) {
  if (!Array.isArray(fills) || !trade) return null;
  const byStop = findFillForOrder(fills, trade.stop_order_id);
  if (byStop) return { ...byStop, source: "broker stop fill" };
  const byTarget = findFillForOrder(fills, trade.target_order_id);
  if (byTarget) return { ...byTarget, source: "broker target fill" };

  if (!trade.broker_contract_id) return null;
  const exitAction = trade.side === "long" ? "Sell" : "Buy";
  const openedAt = trade.opened_at ? Date.parse(trade.opened_at) : 0;
  const contractFills = fills.filter((f) => {
    if (String(f.contractId) !== String(trade.broker_contract_id)) return false;
    if (f.action !== exitAction) return false;
    const ts = f.timestamp ? Date.parse(f.timestamp) : 0;
    return !openedAt || !ts || ts >= openedAt - 5000;
  });
  const matched = vwapFill(contractFills);
  return matched ? { ...matched, source: "broker fill" } : null;
}
