const escapeHtml = (value) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
    .replace(/\//g, "&#x2F;");

const escapeRegex = (value) =>
  String(value ?? "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

const stripMongoOperators = (input) => {
  if (Array.isArray(input)) {
    return input.map(stripMongoOperators);
  }
  if (input && typeof input === "object" && !(input instanceof Date)) {
    const clean = {};
    for (const [key, val] of Object.entries(input)) {
      if (
        FORBIDDEN_KEYS.has(key) ||
        key.startsWith("$") ||
        key.includes(".")
      ) {
        continue;
      }
      clean[key] = stripMongoOperators(val);
    }
    return clean;
  }
  return input;
};

const isSafeHttpUrl = (value) => {
  if (!value || typeof value !== "string") return false;
  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
};

module.exports = {
  escapeHtml,
  escapeRegex,
  stripMongoOperators,
  isSafeHttpUrl,
};
