const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const User = require("../models/User");
const MfaTotpReplay = require("../models/MfaTotpReplay");
const asyncHandler = require("../middlewares/asyncHandler");
const {
  generateToken,
  generateMfaChallengeToken,
  verifyMfaChallengeToken,
} = require("../utils/generateToken");
const {
  getBcryptCost,
  getSessionConfig,
} = require("../config/securityConfig");
const {
  createSession,
  rotateRefreshToken,
  markSessionMfaVerified,
  revokeSession,
} = require("../services/sessionService");
const {
  ACCESS_COOKIE_NAME,
} = require("../middlewares/authMiddleware");
const {
  CSRF_COOKIE_NAME,
  setCsrfCookie,
  getCsrfCookieOptions,
} = require("../middlewares/csrfMiddleware");
const {
  generateTotpSecret,
  getMatchingTotpStep,
  buildOtpAuthUri,
  encryptSecret,
  decryptSecret,
  generateRecoveryCodes,
  hashRecoveryCode,
  consumeRecoveryCode,
} = require("../utils/totp");

const REFRESH_COOKIE_NAME = "pricelens_refresh";
const REFRESH_SID_COOKIE_NAME = "pricelens_sid";

const isValidEmail = (email) =>
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || ""));

const constantTimeCompareStrings = (a, b) => {
  if (!a || !b || typeof a !== "string" || typeof b !== "string") return false;
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
};

const claimTotpStep = async (userId, step) => {
  const updated = await MfaTotpReplay.updateOne(
    {
      _id: userId,
      lastUsedStep: { $lt: step },
    },
    { $set: { lastUsedStep: step } }
  );
  if (updated.modifiedCount === 1 || updated.nModified === 1) {
    return true;
  }

  try {
    await MfaTotpReplay.create({ _id: userId, lastUsedStep: step });
    return true;
  } catch (error) {
    if (error?.code === 11000) return false;
    throw error;
  }
};

const consumeTotpCode = async (user, secret, code) => {
  const step = getMatchingTotpStep(secret, code);
  return step !== null && claimTotpStep(user._id, step);
};

const getAuthCookieOptions = (maxAgeMs) => {
  const isProd = process.env.NODE_ENV === "production";
  const options = {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? "none" : "lax",
    path: "/",
  };

  if (maxAgeMs !== undefined) {
    options.maxAge = maxAgeMs;
  }

  return options;
};

const issueSessionCookies = (res, user, session) => {
  const { absoluteTimeoutMs } = getSessionConfig();
  const accessToken = generateToken(user._id, {
    sid: session.sid,
    role: user.role,
    mfaVerified: Boolean(session.mfaVerified),
  });

  // Short-lived access token cookie (15m) + refresh cookies bounded by session timeout
  res.cookie(ACCESS_COOKIE_NAME, accessToken, getAuthCookieOptions(15 * 60 * 1000));
  res.cookie(
    REFRESH_COOKIE_NAME,
    session.refreshToken,
    getAuthCookieOptions(absoluteTimeoutMs)
  );
  res.cookie(
    REFRESH_SID_COOKIE_NAME,
    session.sid,
    getAuthCookieOptions(absoluteTimeoutMs)
  );
  setCsrfCookie(res);
};

const clearSessionCookies = (res) => {
  res.clearCookie(ACCESS_COOKIE_NAME, getAuthCookieOptions());
  res.clearCookie(REFRESH_COOKIE_NAME, getAuthCookieOptions());
  res.clearCookie(REFRESH_SID_COOKIE_NAME, getAuthCookieOptions());
  res.clearCookie(CSRF_COOKIE_NAME, getCsrfCookieOptions(false));
};

const formatUserResponse = (user) => ({
  _id: user._id,
  name: user.name,
  email: user.email,
  role: user.role,
  avatar: user.avatar,
  shopName: user.shopName,
  city: user.city,
  mfaEnabled: Boolean(user.mfaEnabled),
  mfaSetupRequired: user.role === "admin" && !user.mfaEnabled,
});

/**
 * Verify password supporting bcrypt (with transparent cost upgrade) and legacy weaker formats
 * (SHA-256 hex, MD5 hex, or plaintext), transparently rehashing to bcrypt cost >= 12 on success.
 */
const verifyAndRehashPassword = async (plainPassword, user) => {
  const stored = String(user.password || "");
  const targetCost = getBcryptCost();

  if (/^\$2[aby]\$\d{2}\$/.test(stored)) {
    const matched = await bcrypt.compare(plainPassword, stored);
    if (!matched) return false;

    const currentCost = parseInt(stored.split("$")[2], 10);
    if (Number.isFinite(currentCost) && currentCost < targetCost) {
      user.password = await bcrypt.hash(plainPassword, targetCost);
      await user.save();
    }
    return true;
  }

  let legacyMatched = false;
  if (/^[a-f0-9]{64}$/i.test(stored)) {
    const sha256 = crypto.createHash("sha256").update(plainPassword).digest("hex");
    legacyMatched = constantTimeCompareStrings(sha256, stored.toLowerCase());
  } else if (/^[a-f0-9]{32}$/i.test(stored)) {
    const md5 = crypto.createHash("md5").update(plainPassword).digest("hex");
    legacyMatched = constantTimeCompareStrings(md5, stored.toLowerCase());
  } else {
    legacyMatched = constantTimeCompareStrings(plainPassword, stored);
  }

  if (!legacyMatched) return false;

  user.password = await bcrypt.hash(plainPassword, targetCost);
  await user.save();
  return true;
};

const registerUser = asyncHandler(async (req, res) => {
  const {
    name,
    email,
    password,
    role,
    avatar,
    adminSecretKey,
    shopName,
    shopAddress,
    city,
    phone,
    deliveryRadius,
  } = req.body;

  if (!isValidEmail(email)) {
    res.status(400);
    throw new Error("Invalid email format");
  }

  const normalizedEmail = email.trim().toLowerCase();
  const existingUser = await User.findOne({ email: normalizedEmail });

  if (existingUser) {
    res.status(400);
    throw new Error("User already exists");
  }

  if (role === "admin") {
    const configuredKey = process.env.ADMIN_SECRET_KEY;
    if (
      !configuredKey ||
      !constantTimeCompareStrings(adminSecretKey, configuredKey)
    ) {
      res.status(403);
      throw new Error("Invalid admin secret key");
    }
  }

  const hashedPassword = await bcrypt.hash(password, getBcryptCost());

  const user = await User.create({
    name,
    email: normalizedEmail,
    password: hashedPassword,
    role: role || "buyer",
    avatar,
    shopName,
    shopAddress,
    city,
    phone,
    deliveryRadius,
  });

  const session = await createSession({
    userId: user._id,
    mfaVerified: false,
  });

  issueSessionCookies(res, user, session);

  res.status(201).json(formatUserResponse(user));
});

const loginUser = asyncHandler(async (req, res) => {
  const { email, password } = req.body;

  if (!isValidEmail(email)) {
    res.status(400);
    throw new Error("Invalid email format");
  }

  const normalizedEmail = email.trim().toLowerCase();
  const user = await User.findOne({ email: normalizedEmail });

  if (!user) {
    res.status(401);
    throw new Error("Invalid credentials");
  }

  const isMatch = await verifyAndRehashPassword(password, user);

  if (!isMatch) {
    res.status(401);
    throw new Error("Invalid credentials");
  }

  if (user.mfaEnabled) {
    return res.status(200).json({
      mfaRequired: true,
      mfaToken: generateMfaChallengeToken(user._id),
    });
  }

  const session = await createSession({
    userId: user._id,
    mfaVerified: false,
  });

  issueSessionCookies(res, user, session);

  res.status(200).json(formatUserResponse(user));
});

const verifyMfaLogin = asyncHandler(async (req, res) => {
  const { mfaToken, code, recoveryCode } = req.body;

  let decoded;
  try {
    decoded = verifyMfaChallengeToken(mfaToken);
  } catch {
    res.status(401);
    throw new Error("Invalid or expired MFA challenge token");
  }

  const user = await User.findById(decoded.id).select(
    "+mfaSecret +mfaRecoveryCodes"
  );

  if (!user || !user.mfaEnabled) {
    res.status(401);
    throw new Error("MFA is not enabled for this account");
  }

  let verified = false;
  if (code) {
    const secret = decryptSecret(user.mfaSecret);
    verified = await consumeTotpCode(user, secret, code);
  } else if (recoveryCode) {
    const consumed = consumeRecoveryCode(recoveryCode, user.mfaRecoveryCodes);
    if (consumed.matched) {
      user.mfaRecoveryCodes = consumed.remaining;
      await user.save();
      verified = true;
    }
  }

  if (!verified) {
    return res.status(401).json({
      message: "Invalid MFA verification code",
      code: "INVALID_MFA_CODE",
    });
  }

  const session = await createSession({
    userId: user._id,
    mfaVerified: true,
  });

  issueSessionCookies(res, user, session);

  res.status(200).json(formatUserResponse(user));
});

const setupMfa = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id).select("+mfaPendingSecret");
  if (!user) {
    res.status(404);
    throw new Error("User not found");
  }

  const secret = generateTotpSecret();
  user.mfaPendingSecret = encryptSecret(secret);
  await user.save();

  const otpauthUrl = buildOtpAuthUri({
    secret,
    email: user.email,
    issuer: "PriceLens",
  });

  res.status(200).json({
    secret,
    otpauthUrl,
  });
});

const verifySetupMfa = asyncHandler(async (req, res) => {
  const { code } = req.body;
  const user = await User.findById(req.user._id).select(
    "+mfaPendingSecret +mfaSecret +mfaRecoveryCodes"
  );

  if (!user || !user.mfaPendingSecret) {
    res.status(400);
    throw new Error("MFA setup has not been initiated");
  }

  const secret = decryptSecret(user.mfaPendingSecret);
  const step = getMatchingTotpStep(secret, code);
  if (step === null || !(await claimTotpStep(user._id, step))) {
    res.status(400);
    throw new Error("Invalid TOTP verification code");
  }

  const recoveryCodes = generateRecoveryCodes(8);
  user.mfaSecret = encryptSecret(secret);
  user.mfaPendingSecret = "";
  user.mfaEnabled = true;
  user.mfaRecoveryCodes = recoveryCodes.map(hashRecoveryCode);
  await user.save();

  if (req.sessionId) {
    await markSessionMfaVerified(req.sessionId);
    const { absoluteTimeoutMs } = getSessionConfig();
    const accessToken = generateToken(user._id, {
      sid: req.sessionId,
      role: user.role,
      mfaVerified: true,
    });
    res.cookie(ACCESS_COOKIE_NAME, accessToken, getAuthCookieOptions(15 * 60 * 1000));
    res.cookie(
      REFRESH_SID_COOKIE_NAME,
      req.sessionId,
      getAuthCookieOptions(absoluteTimeoutMs)
    );
  }

  res.status(200).json({
    success: true,
    mfaEnabled: true,
    recoveryCodes,
    user: formatUserResponse(user),
  });
});

const disableMfa = asyncHandler(async (req, res) => {
  const { password, code, recoveryCode } = req.body;
  const user = await User.findById(req.user._id).select(
    "+password +mfaSecret +mfaRecoveryCodes"
  );

  if (!user) {
    res.status(404);
    throw new Error("User not found");
  }

  if (user.role === "admin") {
    res.status(403);
    throw new Error("MFA cannot be disabled for admin accounts");
  }

  const passwordValid = await verifyAndRehashPassword(password, user);
  if (!passwordValid) {
    res.status(401);
    throw new Error("Invalid password");
  }

  let verified = false;
  if (code && user.mfaSecret) {
    verified = await consumeTotpCode(
      user,
      decryptSecret(user.mfaSecret),
      code
    );
  } else if (recoveryCode) {
    const consumed = consumeRecoveryCode(recoveryCode, user.mfaRecoveryCodes);
    verified = consumed.matched;
  }

  if (!verified) {
    res.status(401);
    throw new Error("Invalid MFA code");
  }

  user.mfaEnabled = false;
  user.mfaSecret = "";
  user.mfaPendingSecret = "";
  user.mfaRecoveryCodes = [];
  await user.save();

  res.status(200).json({
    success: true,
    mfaEnabled: false,
  });
});

const refreshSession = asyncHandler(async (req, res) => {
  const sid = req.cookies?.[REFRESH_SID_COOKIE_NAME];
  const refreshToken = req.cookies?.[REFRESH_COOKIE_NAME];

  if (!sid || !refreshToken) {
    return res.status(401).json({
      success: false,
      code: "REFRESH_INVALID",
      message: "Refresh session is missing, invalid, or expired.",
    });
  }

  let rotated;
  try {
    rotated = await rotateRefreshToken(sid, refreshToken);
  } catch (error) {
    console.error("Refresh session validation failed", {
      errorName: error?.name || "Error",
    });
    return res.status(503).json({
      success: false,
      code: "REFRESH_UNAVAILABLE",
      message: "Session refresh is temporarily unavailable.",
    });
  }

  if (!rotated.valid) {
    clearSessionCookies(res);
    return res.status(401).json({
      success: false,
      code: "REFRESH_INVALID",
      message: "Refresh session is invalid or expired.",
    });
  }

  let user;
  try {
    user = await User.findById(rotated.session.user).select("-password");
  } catch (error) {
    console.error("Refresh user lookup failed", {
      errorName: error?.name || "Error",
    });
    return res.status(503).json({
      success: false,
      code: "REFRESH_UNAVAILABLE",
      message: "Session refresh is temporarily unavailable.",
    });
  }

  if (!user) {
    clearSessionCookies(res);
    return res.status(401).json({
      success: false,
      code: "REFRESH_INVALID",
      message: "Refresh session is invalid or expired.",
    });
  }

  issueSessionCookies(res, user, {
    ...rotated.session.toObject?.() ?? rotated.session,
    sid,
    refreshToken: rotated.refreshToken,
  });

  res.status(200).json(formatUserResponse(user));
});

const logoutUser = asyncHandler(async (req, res) => {
  const sid = req.sessionId || req.cookies?.[REFRESH_SID_COOKIE_NAME];
  if (sid) {
    await revokeSession(sid);
  }
  clearSessionCookies(res);
  res.status(200).json({ success: true, message: "Logged out" });
});

const getCsrfToken = asyncHandler(async (req, res) => {
  const token = setCsrfCookie(res);
  res.status(200).json({ csrfToken: token });
});

const getProfile = asyncHandler(async (req, res) => {
  res.status(200).json(formatUserResponse(req.user));
});

const updateProfile = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id);

  if (!user) {
    res.status(404);
    throw new Error("User not found");
  }

  user.avatar = req.body.avatar ?? user.avatar;
  await user.save();

  res.status(200).json({
    success: true,
    ...formatUserResponse(user),
  });
});

module.exports = {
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
  verifyAndRehashPassword,
};
