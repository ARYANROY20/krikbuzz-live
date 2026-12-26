const REQUIRED_PRODUCTION_ENV = ["MONGODB_URI", "JWT_SECRET", "CLIENT_URL"];

export const validateProductionEnvironment = (env) => {
  if (env.NODE_ENV !== "production") return;
  const missing = REQUIRED_PRODUCTION_ENV.filter((name) => typeof env[name] !== "string" || !env[name].trim());
  if (missing.length) {
    throw new Error(`Missing required production environment variable(s): ${missing.join(", ")}`);
  }
};

export const createCorsOptions = (env) => {
  if (env.NODE_ENV !== "production") return { origin: env.CLIENT_URL };
  const allowedOrigin = env.CLIENT_URL;
  return {
    origin: (requestOrigin, callback) => {
      callback(null, requestOrigin === allowedOrigin ? allowedOrigin : false);
    },
  };
};

export const shouldStartDemoSimulator = (env) =>
  env.DEMO_SIMULATOR_ENABLED?.toLowerCase() === "true";
