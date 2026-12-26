const API_BASE_URL = import.meta.env?.VITE_API_BASE_URL || "http://localhost:5000";

export const requestJson = async (path, {
  method = "GET",
  body,
  token,
  signal,
  fetchImpl = globalThis.fetch,
} = {}) => {
  const headers = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;

  const response = await fetchImpl(`${API_BASE_URL}${path}`, {
    method,
    headers,
    ...(signal ? { signal } : {}),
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

export const fetchMatches = (options = {}) => requestJson("/api/matches", options);

export const fetchBallHistory = (matchId, since = 0, options = {}) => {
  const safeSince = Number.isSafeInteger(since) && since >= 0 ? since : 0;
  return requestJson(
    `/api/matches/${encodeURIComponent(matchId)}/balls?since=${safeSince}`,
    options,
  );
};

export const submitPrediction = (matchId, { innings, over, bucket }, token, options = {}) => requestJson(
  `/api/matches/${encodeURIComponent(matchId)}/predictions`,
  { ...options, method: "POST", token, body: { innings, over, bucket } },
);

export const fetchMyPrediction = (matchId, { cycleId, innings, over }, token, options = {}) => {
  const query = new URLSearchParams({ cycleId: String(cycleId), innings: String(innings), over: String(over) });
  return requestJson(
    `/api/matches/${encodeURIComponent(matchId)}/predictions/me?${query}`,
    { ...options, token },
  );
};

export const fetchLeaderboard = (matchId, options = {}) => requestJson(
  `/api/matches/${encodeURIComponent(matchId)}/leaderboard`,
  options,
);

export const fetchChatHistory = (matchId, cycleId, options = {}) => {
  const cycleQuery = cycleId === undefined ? "" : `?cycleId=${encodeURIComponent(cycleId)}`;
  return requestJson(`/api/matches/${encodeURIComponent(matchId)}/chat${cycleQuery}`, options);
};

export const fetchCommentaryHistory = (matchId, cycleId, options = {}) => {
  const cycleQuery = cycleId === undefined ? "" : `?cycleId=${encodeURIComponent(cycleId)}`;
  return requestJson(`/api/matches/${encodeURIComponent(matchId)}/commentary${cycleQuery}`, options);
};

export const askMatchQuestion = (matchId, question, options = {}) => requestJson(
  `/api/matches/${encodeURIComponent(matchId)}/ask`,
  { ...options, method: "POST", body: { question } },
);

export const postChatMessage = (matchId, text, token, options = {}) => requestJson(
  `/api/matches/${encodeURIComponent(matchId)}/chat`,
  { ...options, method: "POST", token, body: { text } },
);

export const authenticateChatUser = (mode, credentials, options = {}) => requestJson(
  `/api/auth/${mode === "signup" ? "signup" : "login"}`,
  { ...options, method: "POST", body: credentials },
);

export const createChatWebSocketUrl = (matchId, cycleId) => {
  return createMatchWebSocketUrl(matchId, cycleId);
};

export const createMatchWebSocketUrl = (matchId, cycleId, since) => {
  const url = new URL("/ws", API_BASE_URL);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.searchParams.set("matchId", matchId);
  if (cycleId !== undefined && cycleId !== null) url.searchParams.set("cycleId", String(cycleId));
  if (since !== undefined && Number.isSafeInteger(since) && since >= 0) url.searchParams.set("since", String(since));
  return url.toString();
};
