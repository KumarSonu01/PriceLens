const crypto = require("crypto");
const { getAllowedOrigins } = require("../config/securityConfig");

const CSRF_COOKIE_NAME = "pricelens_csrf";
const CSRF_HEADER_NAME = "x-csrf-token";
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

const generateCsrfToken = () => crypto.randomBytes(32).toString("hex");

const getCsrfCookieOptions = (includeMaxAge = true) => {
  const isProd = process.env.NODE_ENV === "production";
  const options = {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? "none" : "lax",
    path: "/",
  };

  if (includeMaxAge) {
    options.maxAge = 24 * 60 * 60 * 1000;
  }

  return options;
};

const setCsrfCookie = (res, token = generateCsrfToken()) => {
  res.cookie(CSRF_COOKIE_NAME, token, getCsrfCookieOptions());
  return token;
};

const constantTimeEqual = (a, b) => {
  if (!a || !b || typeof a !== "string" || typeof b !== "string") return false;
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
};

const csrfProtection = (req, res, next) => {
  if (SAFE_METHODS.has(req.method)) {
    return next();
  }

  const isRefreshRequest =
    req.method === "POST" &&
    req.originalUrl.split("?")[0] === "/api/auth/refresh";
  if (isRefreshRequest) {
    const refreshToken = req.cookies?.pricelens_refresh;
    const origin = req.get("Origin");
    const isCrossSiteWithoutOrigin =
      !origin && req.get("Sec-Fetch-Site") === "cross-site";

    if (
      !refreshToken ||
      isCrossSiteWithoutOrigin ||
      (origin && !getAllowedOrigins().includes(origin))
    ) {
      return res.status(401).json({
        success: false,
        code: "REFRESH_INVALID",
        message: "Refresh session is missing, invalid, or expired.",
      });
    }

    return next();
  }

  const usesCookieAuth = Boolean(
    req.cookies?.pricelens_access || req.cookies?.pricelens_refresh
  );

  // Anonymous auth requests and signed webhooks do not use cookie authentication.
  if (!usesCookieAuth) {
    return next();
  }

  const cookieToken = req.cookies?.[CSRF_COOKIE_NAME];
  const headerToken = req.get(CSRF_HEADER_NAME);

  if (!constantTimeEqual(cookieToken, headerToken)) {
    return res.status(403).json({
      message: "Invalid or missing CSRF token",
    });
  }

  return next();
};

module.exports = {
  CSRF_COOKIE_NAME,
  CSRF_HEADER_NAME,
  generateCsrfToken,
  getCsrfCookieOptions,
  setCsrfCookie,
  csrfProtection,
};
