const User = require("../models/User");
const { verifyAccessToken } = require("../utils/generateToken");
const { validateAndTouchSession } = require("../services/sessionService");

const ACCESS_COOKIE_NAME = "pricelens_access";

const extractTokenFromRequest = (req) => {
  if (req.cookies && req.cookies[ACCESS_COOKIE_NAME]) {
    return { token: req.cookies[ACCESS_COOKIE_NAME], source: "cookie" };
  }
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith("Bearer ")) {
    return { token: authHeader.slice(7).trim(), source: "header" };
  }
  return { token: null, source: null };
};

const protect = async (req, res, next) => {
  const { token, source } = extractTokenFromRequest(req);

  if (!token) {
    return res.status(401).json({
      message: "Not authorized, no token",
      code: "AUTH_REQUIRED",
    });
  }

  try {
    const decoded = verifyAccessToken(token);

    if (decoded.sid) {
      const sessionCheck = await validateAndTouchSession(decoded.sid);
      if (!sessionCheck.valid) {
        return res.status(401).json({
          message: sessionCheck.reason || "Session expired",
          code: "AUTH_SESSION_INVALID",
        });
      }
      req.sessionId = decoded.sid;
      req.sessionMfaVerified = Boolean(sessionCheck.session?.mfaVerified);
    } else {
      return res.status(401).json({
        message: "Not authorized, invalid session",
        code: "AUTH_SESSION_INVALID",
      });
    }

    const user = await User.findById(decoded.id).select("-password");
    if (!user) {
      return res.status(401).json({
        message: "User not found",
        code: "AUTH_USER_NOT_FOUND",
      });
    }

    req.user = user;
    req.authSource = source;
    next();
  } catch {
    return res.status(401).json({
      message: "Not authorized, token failed",
      code: "AUTH_INVALID",
    });
  }
};

const requireMfaVerified = (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({ message: "Not authorized" });
  }

  if (req.user.role !== "admin") {
    return next();
  }

  if (!req.user.mfaEnabled) {
    return res.status(403).json({
      message: "Multi-factor authentication enrollment is required for admin accounts",
      code: "MFA_SETUP_REQUIRED",
    });
  }

  if (!req.sessionMfaVerified) {
    return res.status(403).json({
      message: "Multi-factor authentication verification is required",
      code: "MFA_REQUIRED",
    });
  }

  next();
};

module.exports = {
  ACCESS_COOKIE_NAME,
  extractTokenFromRequest,
  protect,
  requireMfaVerified,
};
