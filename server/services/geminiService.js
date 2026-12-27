import { GoogleGenAI } from "@google/genai";

const DEFAULT_MODEL = "gemini-3.5-flash-lite";
const DEFAULT_TIMEOUT_MS = 12_000;
const SAFE_CATEGORIES = new Set([
  "missing_configuration",
  "timeout_or_abort",
  "provider_http_failure",
  "provider_failure",
  "blocked_output",
  "empty_output",
]);

export class GeminiServiceError extends Error {
  constructor(category = "provider_failure", status) {
    super("Gemini service is temporarily unavailable");
    this.name = "GeminiServiceError";
    this.category = category;
    if (Number.isInteger(status) && status >= 100 && status <= 599) this.status = status;
  }
}

const getSafeDiagnostic = (error) => ({
  category: SAFE_CATEGORIES.has(error?.category) ? error.category : "provider_failure",
  ...(Number.isInteger(error?.status) && error.status >= 100 && error.status <= 599
    ? { status: error.status }
    : {}),
});

const getResponseText = (response) => {
  const candidate = response?.candidates?.[0];
  if (response?.promptFeedback?.blockReason
    || ["SAFETY", "BLOCKLIST", "PROHIBITED_CONTENT"].includes(candidate?.finishReason)) {
    throw new GeminiServiceError("blocked_output");
  }
  if (!Array.isArray(candidate?.content?.parts)) return "";
  return candidate.content.parts
    .filter((part) => typeof part?.text === "string")
    .map((part) => part.text)
    .join("")
    .trim();
};

export const createGeminiService = ({
  env = process.env,
  logger = console,
  clientFactory = (apiKey) => new GoogleGenAI({ apiKey }),
} = {}) => {
  let cachedKey;
  let cachedClient;

  const logFailure = (error) => {
    try {
      logger.error?.("Gemini request failed:", getSafeDiagnostic(error));
    } catch {
      // Logging must not alter the generic provider failure behavior.
    }
  };

  const generateText = async ({
    systemInstruction,
    contents,
    responseMimeType,
    responseJsonSchema,
    timeoutMs = DEFAULT_TIMEOUT_MS,
  } = {}) => {
    const apiKey = env.GEMINI_API_KEY;
    if (typeof apiKey !== "string" || !apiKey.trim()) {
      const error = new GeminiServiceError("missing_configuration");
      logFailure(error);
      throw error;
    }
    if (typeof systemInstruction !== "string" || typeof contents !== "string") {
      const error = new GeminiServiceError("provider_failure");
      logFailure(error);
      throw error;
    }

    const model = typeof env.GEMINI_MODEL === "string" && env.GEMINI_MODEL.trim()
      ? env.GEMINI_MODEL.trim()
      : DEFAULT_MODEL;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      if (cachedClient === undefined || cachedKey !== apiKey) {
        cachedClient = clientFactory(apiKey);
        cachedKey = apiKey;
      }
      const response = await cachedClient.models.generateContent({
        model,
        contents,
        config: {
          systemInstruction,
          abortSignal: controller.signal,
          httpOptions: { timeout: timeoutMs },
          ...(responseMimeType ? { responseMimeType } : {}),
          ...(responseJsonSchema ? { responseJsonSchema } : {}),
        },
      });
      const text = getResponseText(response);
      if (!text) throw new GeminiServiceError("empty_output");
      return text;
    } catch (error) {
      if (error instanceof GeminiServiceError) {
        logFailure(error);
        throw error;
      }
      const normalized = new GeminiServiceError(
        controller.signal.aborted || error?.name === "AbortError"
          ? "timeout_or_abort"
          : Number.isInteger(error?.status) ? "provider_http_failure" : "provider_failure",
        error?.status,
      );
      logFailure(normalized);
      throw normalized;
    } finally {
      clearTimeout(timer);
    }
  };

  return { generateText };
};

const sharedGeminiService = createGeminiService();

export const generateGeminiText = (request) => sharedGeminiService.generateText(request);
