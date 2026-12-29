const STORAGE_KEY = "krikbuzz.session";

export const isSessionValid = (session, nowSeconds = Date.now() / 1000) => {
  if (!session || typeof session.token !== "string" || !session.token) return false;
  try {
    const payload = session.token.split(".")[1];
    if (!payload) return false;
    const normalized = payload.replaceAll("-", "+").replaceAll("_", "/");
    const claims = JSON.parse(globalThis.atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=")));
    return Number.isFinite(claims.exp) && claims.exp > nowSeconds;
  } catch {
    return false;
  }
};

export const readSession = (storage = globalThis.sessionStorage) => {
  try {
    const session = JSON.parse(storage?.getItem(STORAGE_KEY) ?? "null");
    if (isSessionValid(session)) return session;
    storage?.removeItem(STORAGE_KEY);
  } catch {
    storage?.removeItem?.(STORAGE_KEY);
  }
  return null;
};

export const writeSession = (session, storage = globalThis.sessionStorage) => {
  if (session && isSessionValid(session)) storage?.setItem(STORAGE_KEY, JSON.stringify(session));
  else storage?.removeItem(STORAGE_KEY);
};
