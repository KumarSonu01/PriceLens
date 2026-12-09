const crypto = require("crypto");
const mongoose = require("mongoose");
const Session = require("../models/Session");
const { getSessionConfig } = require("../config/securityConfig");

// In-memory store mirrors/backs sessions when MongoDB is not connected (e.g. unit tests)
const memorySessions = new Map();

const isDbConnected = () => mongoose.connection.readyState === 1;

const hashToken = (token) =>
  crypto.createHash("sha256").update(String(token || "")).digest("hex");

const createSession = async ({ userId, mfaVerified = false, now = Date.now() }) => {
  const { absoluteTimeoutMs } = getSessionConfig();
  const sid = crypto.randomBytes(32).toString("hex");
  const refreshToken = crypto.randomBytes(32).toString("hex");
  const refreshTokenHash = hashToken(refreshToken);
  const lastActivityAt = new Date(now);
  const absoluteExpiresAt = new Date(now + absoluteTimeoutMs);

  const sessionData = {
    sid,
    user: userId,
    mfaVerified,
    refreshTokenHash,
    lastActivityAt,
    absoluteExpiresAt,
    revoked: false,
  };

  if (isDbConnected()) {
    await Session.create(sessionData);
  }
  memorySessions.set(sid, { ...sessionData });

  return { ...sessionData, refreshToken };
};

const getSessionBySid = async (sid) => {
  if (!sid) return null;
  if (isDbConnected()) {
    const doc = await Session.findOne({ sid });
    if (doc) return doc;
  }
  return memorySessions.get(sid) || null;
};

const validateAndTouchSession = async (sid, { now = Date.now() } = {}) => {
  const session = await getSessionBySid(sid);
  if (!session || session.revoked) {
    return { valid: false, reason: "Session not found or revoked" };
  }

  const { idleTimeoutMs } = getSessionConfig();
  const absExpMs = new Date(session.absoluteExpiresAt).getTime();
  const lastActMs = new Date(session.lastActivityAt).getTime();

  if (now > absExpMs) {
    await revokeSession(sid);
    return { valid: false, reason: "Session absolute lifetime expired" };
  }

  if (now - lastActMs > idleTimeoutMs) {
    await revokeSession(sid);
    return { valid: false, reason: "Session idle timeout expired" };
  }

  const newActivity = new Date(now);
  if (isDbConnected() && typeof session.save === "function") {
    session.lastActivityAt = newActivity;
    await session.save();
  }
  const mem = memorySessions.get(sid);
  if (mem) {
    mem.lastActivityAt = newActivity;
  }

  return { valid: true, session };
};

const rotateRefreshToken = async (sid, presentedRefreshToken, { now = Date.now() } = {}) => {
  const check = await validateAndTouchSession(sid, { now });
  if (!check.valid) return { valid: false, reason: check.reason };

  const session = check.session;
  const presentedHash = Buffer.from(hashToken(presentedRefreshToken), "utf8");
  const storedHash = Buffer.from(String(session.refreshTokenHash || ""), "utf8");

  if (
    presentedHash.length !== storedHash.length ||
    !crypto.timingSafeEqual(presentedHash, storedHash)
  ) {
    await revokeSession(sid);
    return { valid: false, reason: "Invalid refresh token" };
  }

  const nextRefreshToken = crypto.randomBytes(32).toString("hex");
  const nextRefreshHash = hashToken(nextRefreshToken);

  if (isDbConnected() && typeof session.save === "function") {
    session.refreshTokenHash = nextRefreshHash;
    await session.save();
  }
  const mem = memorySessions.get(sid);
  if (mem) {
    mem.refreshTokenHash = nextRefreshHash;
  }

  return {
    valid: true,
    session,
    refreshToken: nextRefreshToken,
  };
};

const markSessionMfaVerified = async (sid) => {
  if (!sid) return;
  if (isDbConnected()) {
    await Session.updateOne({ sid }, { $set: { mfaVerified: true } });
  }
  const mem = memorySessions.get(sid);
  if (mem) {
    mem.mfaVerified = true;
  }
};

const revokeSession = async (sid) => {
  if (!sid) return;
  if (isDbConnected()) {
    await Session.updateOne({ sid }, { $set: { revoked: true } });
  }
  const mem = memorySessions.get(sid);
  if (mem) {
    mem.revoked = true;
  }
};

const clearMemorySessions = () => {
  memorySessions.clear();
};

module.exports = {
  createSession,
  getSessionBySid,
  validateAndTouchSession,
  rotateRefreshToken,
  markSessionMfaVerified,
  revokeSession,
  clearMemorySessions,
};
