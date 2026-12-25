const MODERATION_URL = "https://api.openai.com/v1/moderations";
const MODERATION_MODEL = "omni-moderation-latest";
const DEFAULT_TIMEOUT_MS = 5_000;

export class ModerationUnavailableError extends Error {
  constructor() {
    super("Message moderation is temporarily unavailable");
    this.name = "ModerationUnavailableError";
  }
}

export const moderateChatMessage = async (
  text,
  {
    apiKey = process.env.OPENAI_API_KEY,
    fetchImpl = globalThis.fetch,
    timeoutMs = DEFAULT_TIMEOUT_MS,
  } = {},
) => {
  if (typeof apiKey !== "string" || !apiKey.trim() || typeof fetchImpl !== "function") {
    throw new ModerationUnavailableError();
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(MODERATION_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ model: MODERATION_MODEL, input: text }),
      signal: controller.signal,
    });

    if (!response?.ok) throw new ModerationUnavailableError();
    const payload = await response.json();
    const flagged = payload?.results?.[0]?.flagged;
    if (typeof flagged !== "boolean") throw new ModerationUnavailableError();
    return { flagged };
  } catch {
    // Provider errors and response contents are deliberately not surfaced or logged.
    throw new ModerationUnavailableError();
  } finally {
    clearTimeout(timeout);
  }
};
