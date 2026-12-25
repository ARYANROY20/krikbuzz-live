const API_BASE_URL = import.meta.env?.VITE_API_BASE_URL || "http://localhost:5000";

export const requestJson = async (path, {
  method = "GET",
  body,
  token,
  fetchImpl = globalThis.fetch,
} = {}) => {
  const headers = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;

  const response = await fetchImpl(`${API_BASE_URL}${path}`, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  let payload;
  try { payload = await response.json(); } catch { payload = {}; }
  if (!response.ok) {
    const error = new Error(payload.message || "Request failed");
    error.status = response.status;
    error.retryAfterSeconds = payload.retryAfterSeconds;
    throw error;
  }
  return payload;
};

export const fetchChatHistory = (matchId, cycleId, options = {}) => {
  const cycleQuery = cycleId === undefined ? "" : `?cycleId=${encodeURIComponent(cycleId)}`;
  return requestJson(`/api/matches/${encodeURIComponent(matchId)}/chat${cycleQuery}`, options);
};

export const postChatMessage = (matchId, text, token, options = {}) => requestJson(
  `/api/matches/${encodeURIComponent(matchId)}/chat`,
  { ...options, method: "POST", token, body: { text } },
);

export const authenticateChatUser = (mode, credentials, options = {}) => requestJson(
  `/api/auth/${mode === "signup" ? "signup" : "login"}`,
  { ...options, method: "POST", body: credentials },
);

export const createChatWebSocketUrl = (matchId, cycleId) => {
  const url = new URL("/ws", API_BASE_URL);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.searchParams.set("matchId", matchId);
  if (cycleId !== undefined && cycleId !== null) url.searchParams.set("cycleId", String(cycleId));
  return url.toString();
};
