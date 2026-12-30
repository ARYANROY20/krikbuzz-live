export const getApiConfigurationError = (env = import.meta.env ?? {}) =>
  env.PROD === true && !env.VITE_API_BASE_URL?.trim()
    ? "The live API is not configured. Set VITE_API_BASE_URL in the Vercel project and redeploy."
    : "";

export const getApiBaseUrl = (env = import.meta.env ?? {}) => {
  const configured = env.VITE_API_BASE_URL?.trim();
  if (configured) return configured.replace(/\/+$/, "");
  if (env.PROD === true) throw new Error(getApiConfigurationError(env));
  return "http://localhost:5000";
};

export const buildApiUrl = (path, env = import.meta.env ?? {}) => `${getApiBaseUrl(env)}${path}`;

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

  const response = await fetchImpl(buildApiUrl(path), {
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
    if (token && response.status === 401 && typeof window !== "undefined") {
      window.dispatchEvent(new Event("krikbuzz:session-expired"));
    }
    throw error;
  }
  return payload;
};

export const fetchMatches = (options = {}) => requestJson("/api/matches", options);

export const fetchBallHistory = (matchId, since = 0, options = {}) => {
  const safeSince = Number.isSafeInteger(since) && since >= 0 ? since : 0;
  const { cycleId, ...requestOptions } = options;
  const query = new URLSearchParams({ since: String(safeSince) });
  if (Number.isSafeInteger(cycleId) && cycleId >= 1) query.set("cycleId", String(cycleId));
  return requestJson(
    `/api/matches/${encodeURIComponent(matchId)}/balls?${query}`,
    requestOptions,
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

export const createChatWebSocketUrl = (matchId, cycleId, since) => {
  return createMatchWebSocketUrl(matchId, cycleId, since);
};

export const createMatchWebSocketUrl = (matchId, cycleId, since, baseUrl = getApiBaseUrl()) => {
  const url = new URL("/ws", baseUrl);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.searchParams.set("matchId", matchId);
  if (cycleId !== undefined && cycleId !== null) url.searchParams.set("cycleId", String(cycleId));
  if (since !== undefined && Number.isSafeInteger(since) && since >= 0) url.searchParams.set("since", String(since));
  return url.toString();
};
