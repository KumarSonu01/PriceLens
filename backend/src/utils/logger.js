const SENSITIVE_KEY_PATTERN =
  /password|pass|token|secret|cookie|authorization|auth|email|mfa|totp|otp|recovery|api_key|apikey/i;

const EMAIL_PATTERN = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const BEARER_PATTERN = /\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi;
const JWT_PATTERN = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}\b/g;
const COOKIE_PAIR_PATTERN =
  /\b(pricelens_access|pricelens_refresh|pricelens_csrf|connect\.sid)=[^;\s]+/gi;

const redactSensitiveString = (text) => {
  return String(text)
    .replace(BEARER_PATTERN, "Bearer [REDACTED]")
    .replace(JWT_PATTERN, "[REDACTED_JWT]")
    .replace(COOKIE_PAIR_PATTERN, "$1=[REDACTED]")
    .replace(EMAIL_PATTERN, "[REDACTED_EMAIL]");
};

const redactSensitiveData = (value, seen = new WeakSet()) => {
  if (value === null || value === undefined) return value;
  if (typeof value === "string") return redactSensitiveString(value);
  if (typeof value !== "object") return value;
  if (value instanceof Error) {
    return `${value.name}: ${redactSensitiveString(value.message)}`;
  }
  if (seen.has(value)) return "[Circular]";
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => redactSensitiveData(item, seen));
  }

  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (SENSITIVE_KEY_PATTERN.test(k)) {
      out[k] = "[REDACTED]";
    } else {
      out[k] = redactSensitiveData(v, seen);
    }
  }
  return out;
};

let loggerInstalled = false;

const installLoggerFilter = () => {
  if (loggerInstalled) return;
  loggerInstalled = true;

  for (const method of ["log", "info", "warn", "error"]) {
    const original = console[method].bind(console);
    console[method] = (...args) => {
      const sanitized = args.map((arg) => redactSensitiveData(arg));
      original(...sanitized);
    };
  }
};

module.exports = {
  redactSensitiveString,
  redactSensitiveData,
  installLoggerFilter,
};
