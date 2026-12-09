const express = require("express");

const {
  registerUser,
  loginUser,
  verifyMfaLogin,
  setupMfa,
  verifySetupMfa,
  disableMfa,
  refreshSession,
  logoutUser,
  getCsrfToken,
  getProfile,
  updateProfile,
} = require("../controllers/authController");

const {
  protect,
  requireMfaVerified,
} = require("../middlewares/authMiddleware");

const validate = require("../middlewares/validateMiddleware");

const {
  loginRateLimiter,
  signupRateLimiter,
  mfaRateLimiter,
} = require("../middlewares/rateLimitMiddleware");

const {
  registerSchema,
  loginSchema,
  updateProfileSchema,
  mfaVerifySetupSchema,
  mfaLoginSchema,
  mfaDisableSchema,
} = require("../validators/authValidator");

const router = express.Router();

router.post(
  "/register",
  signupRateLimiter,
  validate(registerSchema),
  registerUser
);

router.post(
  "/login",
  loginRateLimiter,
  validate(loginSchema),
  loginUser
);

router.post(
  "/mfa/verify-login",
  mfaRateLimiter,
  validate(mfaLoginSchema),
  verifyMfaLogin
);

router.post("/mfa/setup", protect, mfaRateLimiter, setupMfa);

router.post(
  "/mfa/verify-setup",
  protect,
  mfaRateLimiter,
  validate(mfaVerifySetupSchema),
  verifySetupMfa
);

router.post(
  "/mfa/disable",
  protect,
  mfaRateLimiter,
  validate(mfaDisableSchema),
  disableMfa
);

router.post("/refresh", refreshSession);

router.post("/logout", logoutUser);

router.get("/csrf-token", getCsrfToken);

router.get("/profile", protect, getProfile);

router.put(
  "/profile",
  protect,
  requireMfaVerified,
  validate(updateProfileSchema),
  updateProfile
);

module.exports = router;
