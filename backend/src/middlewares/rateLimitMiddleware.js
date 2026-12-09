const createSlidingWindowLimiter = ({
  windowMs = 15 * 60 * 1000,
  max = 10,
  keyPrefix = "rl",
  keyGenerator = (req) => req.ip || req.socket?.remoteAddress || "unknown",
  message = "Too many requests. Please try again later.",
} = {}) => {
  const store = new Map();

  const middleware = (req, res, next) => {
    const now = Date.now();
    const resolvedWindowMs =
      typeof windowMs === "function" ? windowMs() : windowMs;
    const resolvedMax = typeof max === "function" ? max() : max;
    const key = `${keyPrefix}:${keyGenerator(req)}`;

    const existing = store.get(key) || [];
    const windowStart = now - resolvedWindowMs;
    const active = existing.filter((ts) => ts > windowStart);

    if (active.length >= resolvedMax) {
      const oldestInWindow = active[0];
      const retryAfterSec = Math.max(
        1,
        Math.ceil((oldestInWindow + resolvedWindowMs - now) / 1000)
      );

      res.set("Retry-After", String(retryAfterSec));
      res.set("X-RateLimit-Limit", String(resolvedMax));
      res.set("X-RateLimit-Remaining", "0");
      res.set(
        "X-RateLimit-Reset",
        String(Math.ceil((oldestInWindow + resolvedWindowMs) / 1000))
      );

      store.set(key, active);
      return res.status(429).json({ message });
    }

    active.push(now);
    store.set(key, active);

    res.set("X-RateLimit-Limit", String(resolvedMax));
    res.set("X-RateLimit-Remaining", String(Math.max(0, resolvedMax - active.length)));

    next();
  };

  middleware.reset = () => {
    store.clear();
  };

  return middleware;
};

const envInt = (name, fallback) => {
  const val = Number(process.env[name]);
  return Number.isFinite(val) && val > 0 ? val : fallback;
};

const loginRateLimiter = createSlidingWindowLimiter({
  keyPrefix: "login",
  windowMs: () => envInt("RATE_LIMIT_WINDOW_MS", 15 * 60 * 1000),
  max: () => envInt("RATE_LIMIT_LOGIN_MAX", 10),
  message: "Too many login attempts. Please try again later.",
});

const signupRateLimiter = createSlidingWindowLimiter({
  keyPrefix: "signup",
  windowMs: () => envInt("RATE_LIMIT_WINDOW_MS", 15 * 60 * 1000),
  max: () => envInt("RATE_LIMIT_SIGNUP_MAX", 10),
  message: "Too many signup attempts. Please try again later.",
});

const mfaRateLimiter = createSlidingWindowLimiter({
  keyPrefix: "mfa",
  windowMs: () => envInt("RATE_LIMIT_WINDOW_MS", 15 * 60 * 1000),
  max: () => envInt("RATE_LIMIT_MFA_MAX", 10),
  message: "Too many MFA attempts. Please try again later.",
});

const passwordResetRateLimiter = createSlidingWindowLimiter({
  keyPrefix: "pwreset",
  windowMs: () => envInt("RATE_LIMIT_WINDOW_MS", 15 * 60 * 1000),
  max: () => envInt("RATE_LIMIT_PASSWORD_RESET_MAX", 5),
  message: "Too many password reset requests. Please try again later.",
});

const scrapeRateLimiter = createSlidingWindowLimiter({
  keyPrefix: "scrape",
  windowMs: () => envInt("RATE_LIMIT_SCRAPE_WINDOW_MS", 15 * 60 * 1000),
  max: () => envInt("RATE_LIMIT_SCRAPE_MAX", 20),
  keyGenerator: (req) =>
    req.user?._id?.toString() || req.ip || req.socket?.remoteAddress || "unknown",
  message: "Scraping rate limit exceeded. Please try again later.",
});

const importRateLimiter = createSlidingWindowLimiter({
  keyPrefix: "import",
  windowMs: 60 * 1000,
  max: 10,
  keyGenerator: (req) =>
    req.user?._id?.toString() || req.ip || req.socket?.remoteAddress || "unknown",
  message: "Import rate limit exceeded. Please try again later.",
});

const resetAllRateLimiters = () => {
  loginRateLimiter.reset();
  signupRateLimiter.reset();
  mfaRateLimiter.reset();
  passwordResetRateLimiter.reset();
  scrapeRateLimiter.reset();
  importRateLimiter.reset();
};

module.exports = {
  createSlidingWindowLimiter,
  loginRateLimiter,
  signupRateLimiter,
  mfaRateLimiter,
  passwordResetRateLimiter,
  scrapeRateLimiter,
  importRateLimiter,
  resetAllRateLimiters,
};
