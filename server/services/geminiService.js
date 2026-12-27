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
const SAFE_PROVIDER_CODES = new Set([
  "INVALID_ARGUMENT",
  "UNAUTHENTICATED",
  "PERMISSION_DENIED",
  "RESOURCE_EXHAUSTED",
  "FAILED_PRECONDITION",
  "SAFETY",
  "BLOCKED",
  "PROHIBITED_CONTENT",
  "INTERNAL",
  "UNAVAILABLE",
]);

export class GeminiServiceError extends Error {
  constructor(category = "provider_failure", status, diagnostic = {}) {
    super("Gemini service is temporarily unavailable");
    this.name = "GeminiServiceError";
    this.category = category;
    if (Number.isInteger(status) && status >= 100 && status <= 599) this.status = status;
    if (SAFE_PROVIDER_CODES.has(diagnostic.providerCode)) this.providerCode = diagnostic.providerCode;
    if (diagnostic.diagnosticCategory) this.diagnosticCategory = diagnostic.diagnosticCategory;
  }
}

const safeHttpStatus = (error) => {
  try {
    const status = error?.status ?? error?.statusCode;
    return Number.isInteger(status) && status >= 100 && status <= 599 ? status : undefined;
  } catch {
    return undefined;
  }
};

const safeProviderCode = (error) => {
  try {
    const candidates = [error?.error?.status, error?.providerCode, error?.code];
    return candidates.find((value) => typeof value === "string" && SAFE_PROVIDER_CODES.has(value));
  } catch {
    return undefined;
  }
};

const isAbortError = (error) => {
  try {
    return error?.name === "AbortError";
  } catch {
    return false;
  }
};

const classifyProviderFailure = (error, status, providerCode) => {
  if (["SAFETY", "BLOCKED", "PROHIBITED_CONTENT"].includes(providerCode)) return "safety_block";
  if (status === 401 || status === 403 || ["UNAUTHENTICATED", "PERMISSION_DENIED"].includes(providerCode)) {
    return "authentication";
  }
  if (status === 429 || providerCode === "RESOURCE_EXHAUSTED") return "quota_or_rate_limit";
  if (providerCode === "INVALID_ARGUMENT" || status === 400) {
    // Inspect only for a coarse category. Never return or log the provider text.
    try {
      const providerMessage = error?.error?.message ?? error?.message;
      return typeof providerMessage === "string"
        && /schema|structured.?output|response.?mime.?type/i.test(providerMessage)
        ? "schema_validation"
        : "invalid_argument";
    } catch {
      return "invalid_argument";
    }
  }
  return "unknown_provider_error";
};

const getSafeDiagnostic = (error) => {
  const status = safeHttpStatus(error);
  const providerCode = SAFE_PROVIDER_CODES.has(error?.providerCode)
    ? error.providerCode
    : undefined;
  return {
    category: error?.diagnosticCategory
      ?? (error?.category === "timeout_or_abort" ? "timeout"
        : error?.category === "blocked_output" ? "safety_block"
          : error?.category === "missing_configuration" ? "missing_configuration"
            : SAFE_CATEGORIES.has(error?.category) && error?.category !== "provider_http_failure"
              ? error.category
              : classifyProviderFailure(error, status, providerCode)),
    ...(status !== undefined ? { status } : {}),
    ...(providerCode ? { providerCode } : {}),
  };
};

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
      const timedOut = controller.signal.aborted || isAbortError(error);
      const status = safeHttpStatus(error);
      const providerCode = safeProviderCode(error);
      const normalized = new GeminiServiceError(
        timedOut ? "timeout_or_abort" : status !== undefined ? "provider_http_failure" : "provider_failure",
        status,
        {
          providerCode,
          diagnosticCategory: timedOut ? "timeout" : classifyProviderFailure(error, status, providerCode),
        },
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
