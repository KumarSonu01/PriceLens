const WEAK_OR_DEFAULT_SECRETS = new Set([
  "secret",
  "jwt_secret",
  "your_secret",
  "your_jwt_secret",
  "changeme",
  "default",
  "pricelens",
  "pricelens_secret",
  "password",
  "123456",
  "1234567890",
  "test",
  "replace_with_a_strong_random_secret_at_least_32_chars",
]);

const validateJwtSecret = (secret) => {
  if (!secret || typeof secret !== "string") {
    throw new Error(
      "Fatal security error: JWT_SECRET environment variable is missing."
    );
  }
  const trimmed = secret.trim();
  if (trimmed.length < 32) {
    throw new Error(
      "Fatal security error: JWT_SECRET is too weak (must be at least 32 characters)."
    );
  }
  if (WEAK_OR_DEFAULT_SECRETS.has(trimmed.toLowerCase())) {
    throw new Error(
      "Fatal security error: JWT_SECRET cannot be a default or placeholder value."
    );
  }
  if (new Set(trimmed).size < 8) {
    throw new Error(
      "Fatal security error: JWT_SECRET has insufficient character entropy."
    );
  }
  return trimmed;
};

const getJwtSecret = () => validateJwtSecret(process.env.JWT_SECRET);

const assertStartupSecurityConfig = () => {
  getJwtSecret();
  const adminKey = process.env.ADMIN_SECRET_KEY;
  if (adminKey && WEAK_OR_DEFAULT_SECRETS.has(adminKey.trim().toLowerCase())) {
    throw new Error(
      "Fatal security error: ADMIN_SECRET_KEY cannot be a default or placeholder value."
    );
  }
};

const getJwtConfig = () => ({
  algorithm: "HS256",
  issuer: process.env.JWT_ISSUER || "pricelens-api",
  audience: process.env.JWT_AUDIENCE || "pricelens-client",
  accessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN || "15m",
  mfaExpiresIn: process.env.JWT_MFA_EXPIRES_IN || "5m",
});

const getSessionConfig = () => {
  const idleRaw = Number(process.env.SESSION_IDLE_TIMEOUT_MS);
  const absRaw = Number(process.env.SESSION_ABSOLUTE_TIMEOUT_MS);
  return {
    idleTimeoutMs:
      Number.isFinite(idleRaw) && idleRaw > 0 ? idleRaw : 30 * 60 * 1000,
    absoluteTimeoutMs:
      Number.isFinite(absRaw) && absRaw > 0 ? absRaw : 24 * 60 * 60 * 1000,
  };
};

const getBcryptCost = () => {
  const raw = Number(process.env.BCRYPT_COST);
  return Number.isFinite(raw) && raw >= 10 && raw <= 15 ? raw : 12;
};

const normalizeOrigin = (origin) =>
  String(origin || "").trim().replace(/\/+$/, "");

const getAllowedOrigins = () => {
  const isProd = process.env.NODE_ENV === "production";
  const candidates = [];

  if (process.env.ALLOWED_ORIGINS) {
    for (const part of process.env.ALLOWED_ORIGINS.split(",")) {
      const normalized = normalizeOrigin(part);
      if (normalized) candidates.push(normalized);
    }
  } else if (process.env.CORS_ORIGINS) {
    for (const part of process.env.CORS_ORIGINS.split(",")) {
      const normalized = normalizeOrigin(part);
      if (normalized) candidates.push(normalized);
    }
  }

  if (process.env.FRONTEND_URL) {
    const normalized = normalizeOrigin(process.env.FRONTEND_URL);
    if (normalized) candidates.push(normalized);
  }

  // Always allow local Vite dev origin in non-production unless explicitly omitted via ALLOWED_ORIGINS
  if (!isProd && !process.env.ALLOWED_ORIGINS) {
    candidates.push("http://localhost:5173");
  } else if (candidates.length === 0) {
    candidates.push("http://localhost:5173");
  }

  // Never allow wildcard origin when credentials are enabled
  return [...new Set(candidates.filter((origin) => origin !== "*"))];
};

module.exports = {
  WEAK_OR_DEFAULT_SECRETS,
  validateJwtSecret,
  getJwtSecret,
  assertStartupSecurityConfig,
  getJwtConfig,
  getSessionConfig,
  getBcryptCost,
  getAllowedOrigins,
};
