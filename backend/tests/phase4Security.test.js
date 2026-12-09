const { describe, it, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");
const jwt = require("jsonwebtoken");

// Ensure valid test JWT secret before loading app
const TEST_JWT_SECRET =
  "test_secret_key_for_pricelens_security_suite_at_least_64_bytes_long!";
process.env.NODE_ENV = "test";
process.env.JWT_SECRET = TEST_JWT_SECRET;
process.env.ALLOWED_ORIGINS = "http://localhost:5173,https://pricelens.example.com";
process.env.AVATAR_MAX_FILE_SIZE_BYTES = String(2 * 1024 * 1024);

const app = require("../src/app");
const User = require("../src/models/User");
const MfaTotpReplay = require("../src/models/MfaTotpReplay");
const PriceAlert = require("../src/models/PriceAlert");
const Wishlist = require("../src/models/Wishlist");
const Listing = require("../src/models/Listing");
const Product = require("../src/models/Product");
const {
  validateJwtSecret,
  getJwtConfig,
} = require("../src/config/securityConfig");
const {
  generateToken,
  generateMfaChallengeToken,
  verifyAccessToken,
} = require("../src/utils/generateToken");
const {
  createSession,
  validateAndTouchSession,
  clearMemorySessions,
} = require("../src/services/sessionService");
const {
  generateTotpSecret,
  generateTotpCode,
  getMatchingTotpStep,
  verifyTotpCode,
  generateRecoveryCodes,
  hashRecoveryCode,
  consumeRecoveryCode,
} = require("../src/utils/totp");
const { validateScraperUrl, isPrivateOrReservedIp } = require("../src/utils/ssrfGuard");
const { fetchHtmlWithSession } = require("../src/scrapers/scraperClient");
const { SCRAPER_SELECTORS } = require("../src/scrapers/selectorsConfig");
const { RedirectError } = require("../src/scrapers/scraperErrors");
const {
  createSlidingWindowLimiter,
  importRateLimiter,
  resetAllRateLimiters,
} = require("../src/middlewares/rateLimitMiddleware");
const { requireMfaVerified } = require("../src/middlewares/authMiddleware");
const { verifyWebhookSignature } = require("../src/middlewares/webhookMiddleware");
const { matchesMagicSignature } = require("../src/middlewares/uploadMiddleware");
const { redactSensitiveString, redactSensitiveData } = require("../src/utils/logger");
const { escapeHtml } = require("../src/utils/sanitize");
const { verifyAndRehashPassword } = require("../src/controllers/authController");
const {
  createImportHandler,
  scrapeWithTimeout,
} = require("../src/controllers/adminController");
const { SCRAPER_REGISTRY } = require("../src/services/scraperService");
const { LISTING_SOURCES } = require("../src/constants/listingSources");

const startTestServer = async (expressApp = app) => {
  const server = expressApp.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address();
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
};

describe("Phase 4: Security verification suite", () => {
  const originalFindById = User.findById;
  const originalFindOne = User.findOne;
  const originalReplayUpdateOne = MfaTotpReplay.updateOne;
  const originalReplayCreate = MfaTotpReplay.create;
  const originalAlertFindById = PriceAlert.findById;
  const originalAlertFind = PriceAlert.find;
  const originalWishlistFindById = Wishlist.findById;
  const originalWishlistFind = Wishlist.find;
  const originalListingFindById = Listing.findById;
  const originalProductCount = Product.countDocuments;
  const originalListingCount = Listing.countDocuments;
  const originalUserCount = User.countDocuments;
  const originalAlertCount = PriceAlert.countDocuments;

  beforeEach(() => {
    clearMemorySessions();
    resetAllRateLimiters();
  });

  afterEach(() => {
    User.findById = originalFindById;
    User.findOne = originalFindOne;
    MfaTotpReplay.updateOne = originalReplayUpdateOne;
    MfaTotpReplay.create = originalReplayCreate;
    PriceAlert.findById = originalAlertFindById;
    PriceAlert.find = originalAlertFind;
    Wishlist.findById = originalWishlistFindById;
    Wishlist.find = originalWishlistFind;
    Listing.findById = originalListingFindById;
    Product.countDocuments = originalProductCount;
    Listing.countDocuments = originalListingCount;
    User.countDocuments = originalUserCount;
    PriceAlert.countDocuments = originalAlertCount;
  });

  it("rejects missing, weak, or default JWT secrets", () => {
    assert.throws(() => validateJwtSecret(""), /missing/i);
    assert.throws(() => validateJwtSecret("short-secret"), /weak/i);
    assert.throws(() => validateJwtSecret("a".repeat(40)), /entropy/i);
    assert.throws(
      () => validateJwtSecret("replace_with_a_strong_random_secret_at_least_32_chars"),
      /default/i
    );
    assert.equal(validateJwtSecret(TEST_JWT_SECRET), TEST_JWT_SECRET);
  });

  it("rejects JWT alg: none, expired tokens, and invalid issuer/audience", async () => {
    const header = Buffer.from(
      JSON.stringify({ alg: "none", typ: "JWT" })
    ).toString("base64url");
    const payload = Buffer.from(
      JSON.stringify({
        id: "507f1f77bcf86cd799439011",
        sid: "abc",
        iss: getJwtConfig().issuer,
        aud: getJwtConfig().audience,
        exp: Math.floor(Date.now() / 1000) + 300,
      })
    ).toString("base64url");
    const algNoneToken = `${header}.${payload}.`;

    assert.throws(() => verifyAccessToken(algNoneToken));

    const expiredToken = jwt.sign(
      { id: "507f1f77bcf86cd799439011", sid: "abc" },
      TEST_JWT_SECRET,
      {
        algorithm: "HS256",
        issuer: getJwtConfig().issuer,
        audience: getJwtConfig().audience,
        expiresIn: -10,
      }
    );
    assert.throws(() => verifyAccessToken(expiredToken));

    const wrongAudienceToken = jwt.sign(
      { id: "507f1f77bcf86cd799439011", sid: "abc" },
      TEST_JWT_SECRET,
      {
        algorithm: "HS256",
        issuer: getJwtConfig().issuer,
        audience: "wrong-audience",
        expiresIn: "5m",
      }
    );
    assert.throws(() => verifyAccessToken(wrongAudienceToken));

    const srv = await startTestServer();
    try {
      const r1 = await fetch(`${srv.baseUrl}/api/auth/profile`, {
        headers: { Cookie: `pricelens_access=${algNoneToken}` },
      });
      assert.equal(r1.status, 401);

      const r2 = await fetch(`${srv.baseUrl}/api/auth/profile`, {
        headers: { Cookie: `pricelens_access=${expiredToken}` },
      });
      assert.equal(r2.status, 401);
    } finally {
      await srv.close();
    }
  });

  it("enforces session idle timeout and absolute maximum lifetime", async () => {
    const t0 = 1_700_000_000_000;
    const session = await createSession({
      userId: "507f1f77bcf86cd799439011",
      now: t0,
    });

    // Active within idle timeout succeeds
    const ok = await validateAndTouchSession(session.sid, {
      now: t0 + 10 * 60 * 1000,
    });
    assert.equal(ok.valid, true);

    // Idle > 30m expires session
    const idleExpired = await validateAndTouchSession(session.sid, {
      now: t0 + 10 * 60 * 1000 + 31 * 60 * 1000,
    });
    assert.equal(idleExpired.valid, false);
    assert.match(idleExpired.reason, /idle/i);

    // Absolute > 24h expires session even when recently active
    const origIdle = process.env.SESSION_IDLE_TIMEOUT_MS;
    const origAbs = process.env.SESSION_ABSOLUTE_TIMEOUT_MS;
    process.env.SESSION_IDLE_TIMEOUT_MS = String(60 * 1000);
    process.env.SESSION_ABSOLUTE_TIMEOUT_MS = String(150 * 1000);
    try {
      const session2 = await createSession({
        userId: "507f1f77bcf86cd799439011",
        now: t0,
      });
      assert.equal(
        (await validateAndTouchSession(session2.sid, { now: t0 + 50 * 1000 })).valid,
        true
      );
      assert.equal(
        (await validateAndTouchSession(session2.sid, { now: t0 + 100 * 1000 })).valid,
        true
      );
      assert.equal(
        (await validateAndTouchSession(session2.sid, { now: t0 + 140 * 1000 })).valid,
        true
      );
      const absExpired = await validateAndTouchSession(session2.sid, {
        now: t0 + 151 * 1000,
      });
      assert.equal(absExpired.valid, false);
      assert.match(absExpired.reason, /absolute/i);
    } finally {
      if (origIdle === undefined) delete process.env.SESSION_IDLE_TIMEOUT_MS;
      else process.env.SESSION_IDLE_TIMEOUT_MS = origIdle;
      if (origAbs === undefined) delete process.env.SESSION_ABSOLUTE_TIMEOUT_MS;
      else process.env.SESSION_ABSOLUTE_TIMEOUT_MS = origAbs;
    }
  });

  it("returns 429 with Retry-After on sliding-window rate limit exceeded", async () => {
    const express = require("express");
    const testApp = express();
    const limiter = createSlidingWindowLimiter({
      windowMs: 60_000,
      max: 2,
      keyPrefix: "test-rl",
    });
    testApp.post("/limited", limiter, (req, res) => res.json({ ok: true }));

    const srv = await startTestServer(testApp);
    try {
      const r1 = await fetch(`${srv.baseUrl}/limited`, { method: "POST" });
      const r2 = await fetch(`${srv.baseUrl}/limited`, { method: "POST" });
      const r3 = await fetch(`${srv.baseUrl}/limited`, { method: "POST" });

      assert.equal(r1.status, 200);
      assert.equal(r2.status, 200);
      assert.equal(r3.status, 429);
      const retryAfter = Number(r3.headers.get("retry-after"));
      assert.ok(Number.isFinite(retryAfter) && retryAfter >= 1);
    } finally {
      await srv.close();
    }
  });

  it("limits imports to ten requests per minute per user", async () => {
    const express = require("express");
    const testApp = express();
    testApp.use((req, _res, next) => {
      req.user = { _id: req.get("X-Test-User") };
      next();
    });
    testApp.post("/import", importRateLimiter, (_req, res) => res.json({ ok: true }));

    const srv = await startTestServer(testApp);
    try {
      let response;
      for (let request = 0; request < 10; request++) {
        response = await fetch(`${srv.baseUrl}/import`, {
          method: "POST",
          headers: { "X-Test-User": "admin-a" },
        });
        assert.equal(response.status, 200);
      }

      const limited = await fetch(`${srv.baseUrl}/import`, {
        method: "POST",
        headers: { "X-Test-User": "admin-a" },
      });
      assert.equal(limited.status, 429);
      assert.ok(Number(limited.headers.get("retry-after")) >= 1);

      const otherUser = await fetch(`${srv.baseUrl}/import`, {
        method: "POST",
        headers: { "X-Test-User": "admin-b" },
      });
      assert.equal(otherUser.status, 200);
    } finally {
      await srv.close();
    }
  });

  it("returns clear scrape errors instead of throwing from import handlers", async () => {
    const entry = SCRAPER_REGISTRY.get("amazon");
    const originalScraper = entry.scraper;
    const originalConsoleError = console.error;
    const logs = [];
    console.error = (...args) => logs.push(args);
    const request = {
      body: { url: "https://www.amazon.in/dp/B0TEST" },
    };
    const responseFor = () => ({
      statusCode: 200,
      status(statusCode) {
        this.statusCode = statusCode;
        return this;
      },
      json(body) {
        this.body = body;
        return this;
      },
    });

    try {
      entry.scraper = async () => {
        throw new Error("upstream scraper error");
      };
      const failed = responseFor();
      await createImportHandler(LISTING_SOURCES.AMAZON)(
        request,
        failed,
        (error) => {
          throw error;
        }
      );
      assert.equal(failed.statusCode, 502);
      assert.equal(failed.body.code, "SCRAPE_FAILED");
      assert.deepEqual(logs.at(-1)[1].site, LISTING_SOURCES.AMAZON);
      assert.equal(logs.at(-1)[1].code, "SCRAPE_FAILED");
      assert.ok(Number.isInteger(logs.at(-1)[1].durationMs));

      entry.scraper = async () => {
        const error = new Error("blocked by retailer");
        error.code = "BOT_CHALLENGE";
        throw error;
      };
      const blocked = responseFor();
      await createImportHandler(LISTING_SOURCES.AMAZON)(
        request,
        blocked,
        (error) => {
          throw error;
        }
      );
      assert.equal(blocked.statusCode, 503);
      assert.equal(blocked.body.code, "SCRAPE_BLOCKED");

      entry.scraper = async () => {
        const error = new Error("browser missing");
        error.code = "BROWSER_UNAVAILABLE";
        throw error;
      };
      const browserUnavailable = responseFor();
      await createImportHandler(LISTING_SOURCES.AMAZON)(
        request,
        browserUnavailable,
        (error) => {
          throw error;
        }
      );
      assert.equal(browserUnavailable.statusCode, 503);
      assert.equal(browserUnavailable.body.code, "BROWSER_UNAVAILABLE");

      entry.scraper = (_url, { signal }) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener("abort", () => reject(new Error("aborted")), {
            once: true,
          });
        });
      const timedOut = responseFor();
      await createImportHandler(LISTING_SOURCES.AMAZON, 5)(
        request,
        timedOut,
        (error) => {
          throw error;
        }
      );
      assert.equal(timedOut.statusCode, 504);
      assert.equal(timedOut.body.code, "SCRAPE_TIMEOUT");
    } finally {
      entry.scraper = originalScraper;
      console.error = originalConsoleError;
    }
  });

  it("refreshes with a valid refresh cookie without a CSRF header", async () => {
    const userId = "507f1f77bcf86cd799439011";
    const session = await createSession({ userId, mfaVerified: false });
    User.findById = () => ({
      select: async () => ({
        _id: userId,
        name: "Buyer A",
        email: "buyera@example.com",
        role: "buyer",
        mfaEnabled: false,
      }),
    });

    const srv = await startTestServer();
    try {
      const cookie = `pricelens_refresh=${session.refreshToken}; pricelens_sid=${session.sid}`;
      const rejectedOrigin = await fetch(`${srv.baseUrl}/api/auth/refresh`, {
        method: "POST",
        headers: {
          Cookie: cookie,
          Origin: "https://untrusted.example.net",
        },
      });
      assert.equal(rejectedOrigin.status, 401);
      assert.equal((await rejectedOrigin.json()).code, "REFRESH_INVALID");

      const refreshed = await fetch(`${srv.baseUrl}/api/auth/refresh`, {
        method: "POST",
        headers: {
          Cookie: cookie,
          Origin: "http://localhost:5173",
        },
      });
      assert.equal(refreshed.status, 200);
      assert.equal((await refreshed.json())._id, userId);
      assert.match(refreshed.headers.get("set-cookie") || "", /pricelens_access=/);

      const replayedRefresh = await fetch(
        `${srv.baseUrl}/api/auth/refresh`,
        {
          method: "POST",
          headers: {
            Cookie: cookie,
            Origin: "http://localhost:5173",
          },
        }
      );
      assert.equal(replayedRefresh.status, 401);
      assert.equal((await replayedRefresh.json()).code, "REFRESH_INVALID");

      const missingSession = await fetch(`${srv.baseUrl}/api/auth/refresh`, {
        method: "POST",
      });
      assert.equal(missingSession.status, 401);
      assert.deepEqual(await missingSession.json(), {
        success: false,
        code: "REFRESH_INVALID",
        message: "Refresh session is missing, invalid, or expired.",
      });
    } finally {
      await srv.close();
    }
  });

  it("runs auth and admin checks before import validation and scraping", async () => {
    const userId = "507f1f77bcf86cd799439011";
    const session = await createSession({ userId, mfaVerified: false });
    const accessToken = generateToken(userId, {
      sid: session.sid,
      role: "buyer",
      mfaVerified: false,
    });
    User.findById = () => ({
      select: async () => ({
        _id: userId,
        name: "Buyer A",
        email: "buyera@example.com",
        role: "buyer",
        mfaEnabled: false,
      }),
    });

    const srv = await startTestServer();
    try {
      const unauthenticated = await fetch(
        `${srv.baseUrl}/api/admin/import/amazon`,
        { method: "POST" }
      );
      assert.equal(unauthenticated.status, 401);
      assert.equal((await unauthenticated.json()).code, "AUTH_REQUIRED");

      const nonAdmin = await fetch(`${srv.baseUrl}/api/admin/import/amazon`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: `pricelens_access=${accessToken}; pricelens_csrf=validtoken123`,
          "X-CSRF-Token": "validtoken123",
        },
        body: JSON.stringify({ url: "https://www.amazon.in/dp/B0TEST" }),
      });
      assert.equal(nonAdmin.status, 403);
      assert.equal((await nonAdmin.json()).code, "ADMIN_REQUIRED");
    } finally {
      await srv.close();
    }
  });

  it("rejects cookie-authenticated state-changing requests missing or mismatching CSRF token", async () => {
    const userId = "507f1f77bcf86cd799439011";
    const session = await createSession({ userId, mfaVerified: false });
    const accessToken = generateToken(userId, {
      sid: session.sid,
      role: "buyer",
      mfaVerified: false,
    });

    User.findById = () => ({
      select: async () => ({
        _id: userId,
        name: "Buyer A",
        email: "buyera@example.com",
        role: "buyer",
        mfaEnabled: false,
      }),
    });

    const srv = await startTestServer();
    try {
      // Missing CSRF token -> 403
      const rNoCsrf = await fetch(`${srv.baseUrl}/api/wishlist`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: `pricelens_access=${accessToken}; pricelens_csrf=validtoken123`,
        },
        body: JSON.stringify({ productId: "507f1f77bcf86cd799439099" }),
      });
      assert.equal(rNoCsrf.status, 403);

      // Mismatched CSRF token -> 403
      const rWrongCsrf = await fetch(`${srv.baseUrl}/api/wishlist`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: `pricelens_access=${accessToken}; pricelens_csrf=validtoken123`,
          "X-CSRF-Token": "wrongtoken999",
        },
        body: JSON.stringify({ productId: "507f1f77bcf86cd799439099" }),
      });
      assert.equal(rWrongCsrf.status, 403);

      // Matching CSRF token passes CSRF middleware (reaches auth/handler -> invalid id 400 from Joi)
      const rValidCsrf = await fetch(`${srv.baseUrl}/api/wishlist`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: `pricelens_access=${accessToken}; pricelens_csrf=validtoken123`,
          "X-CSRF-Token": "validtoken123",
        },
        body: JSON.stringify({ productId: "invalid-id" }),
      });
      assert.equal(rValidCsrf.status, 400);

      const logoutWithoutCsrf = await fetch(`${srv.baseUrl}/api/auth/logout`, {
        method: "POST",
        headers: {
          Cookie: `pricelens_access=${accessToken}; pricelens_csrf=validtoken123`,
        },
      });
      assert.equal(logoutWithoutCsrf.status, 403);

      const logoutWithCsrf = await fetch(`${srv.baseUrl}/api/auth/logout`, {
        method: "POST",
        headers: {
          Cookie: `pricelens_access=${accessToken}; pricelens_csrf=validtoken123`,
          "X-CSRF-Token": "validtoken123",
        },
      });
      assert.equal(logoutWithCsrf.status, 200);
    } finally {
      await srv.close();
    }
  });

  it("returns the CSRF token with an HttpOnly double-submit cookie", async () => {
    const srv = await startTestServer();
    try {
      const response = await fetch(`${srv.baseUrl}/api/auth/csrf-token`);
      assert.equal(response.status, 200);
      const { csrfToken } = await response.json();
      const setCookie = response.headers.get("set-cookie") || "";

      assert.ok(csrfToken);
      assert.ok(setCookie.includes(`pricelens_csrf=${csrfToken}`));
      assert.match(setCookie, /SameSite=Lax/i);
      assert.match(setCookie, /HttpOnly/i);
      assert.doesNotMatch(setCookie, /Secure/i);
    } finally {
      await srv.close();
    }
  });

  it("sets cross-site production cookies and clears them with matching options", async () => {
    const originalNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";

    const user = {
      _id: "507f1f77bcf86cd799439011",
      name: "Cookie Test User",
      email: "cookie-test@example.com",
      role: "buyer",
      mfaEnabled: false,
      password: "cookie-test-password",
      save: async () => {},
    };
    User.findOne = async () => user;

    const srv = await startTestServer();
    const getCookies = (response) =>
      (response.headers.get("set-cookie") || "").split(/,(?=\s*pricelens_)/);
    const assertCookieOptions = (cookies, cookieName) => {
      const cookie = cookies.find((value) =>
        value.trimStart().startsWith(`${cookieName}=`)
      );
      assert.ok(cookie, `Expected ${cookieName} cookie`);
      assert.match(cookie, /;\s*Path=\//i);
      assert.match(cookie, /;\s*HttpOnly/i);
      assert.match(cookie, /;\s*Secure/i);
      assert.match(cookie, /;\s*SameSite=None/i);
    };

    try {
      const login = await fetch(`${srv.baseUrl}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: user.email,
          password: "cookie-test-password",
        }),
      });
      assert.equal(login.status, 200);
      const loginCookies = getCookies(login);
      for (const cookieName of [
        "pricelens_access",
        "pricelens_refresh",
        "pricelens_sid",
        "pricelens_csrf",
      ]) {
        assertCookieOptions(loginCookies, cookieName);
      }

      const logout = await fetch(`${srv.baseUrl}/api/auth/logout`, {
        method: "POST",
      });
      assert.equal(logout.status, 200);
      const clearedCookies = getCookies(logout);
      for (const cookieName of [
        "pricelens_access",
        "pricelens_refresh",
        "pricelens_sid",
        "pricelens_csrf",
      ]) {
        assertCookieOptions(clearedCookies, cookieName);
      }
    } finally {
      process.env.NODE_ENV = originalNodeEnv;
      await srv.close();
    }
  });

  it("trusts the Render reverse proxy", () => {
    assert.equal(app.get("trust proxy"), 1);
  });

  it("validates and serves owned avatars, replaces old files, and reports upload errors", async () => {
    const userAId = "507f1f77bcf86cd799439011";
    const userBId = "507f1f77bcf86cd799439022";
    const originalAvatar = "a".repeat(32) + ".png";
    const users = new Map([
      [
        userAId,
        {
          _id: userAId,
          avatar: `/api/users/${userAId}/avatar`,
          avatarFileName: originalAvatar,
          avatarMimeType: "image/png",
          save: async () => {},
        },
      ],
      [
        userBId,
        {
          _id: userBId,
          name: "User B",
          email: "userb@example.com",
          role: "buyer",
          mfaEnabled: true,
          avatar: "",
          avatarFileName: "",
          avatarMimeType: "",
          save: async () => {},
        },
      ],
    ]);

    User.findById = (id) => ({
      select: async () => users.get(String(id)) || null,
    });

    const session = await createSession({ userId: userBId });
    const accessToken = generateToken(userBId, {
      sid: session.sid,
      role: "buyer",
      mfaVerified: false,
    });
    const csrfToken = "avatar-test-csrf-token";
    const cookie = `pricelens_access=${accessToken}; pricelens_csrf=${csrfToken}`;
    const avatarDirectory = path.resolve(__dirname, "../uploads/avatars");
    const uploadedFiles = new Set();
    const validPng = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jXioAAAAASUVORK5CYII=",
      "base64"
    );
    const srv = await startTestServer();

    const uploadImage = async (buffer, filename, mimeType) => {
      const formData = new FormData();
      formData.append("image", new Blob([buffer], { type: mimeType }), filename);
      return fetch(`${srv.baseUrl}/api/upload/avatar?userId=${userAId}`, {
        method: "POST",
        headers: {
          Cookie: cookie,
          "X-CSRF-Token": csrfToken,
        },
        body: formData,
      });
    };

    try {
      const firstUpload = await uploadImage(validPng, "client-name.png", "image/png");
      assert.equal(firstUpload.status, 200);
      const firstData = await firstUpload.json();
      assert.match(
        firstData.imageUrl,
        new RegExp(`^/api/users/${userBId}/avatar\\?v=[a-f0-9]{32}\\.png$`)
      );
      const firstFilename = users.get(userBId).avatarFileName;
      uploadedFiles.add(firstFilename);
      assert.doesNotMatch(firstFilename, /client-name/i);
      assert.equal(users.get(userAId).avatarFileName, originalAvatar);
      assert.equal(users.get(userAId).avatar, `/api/users/${userAId}/avatar`);

      const firstImage = await fetch(`${srv.baseUrl}${firstData.imageUrl}`);
      assert.equal(firstImage.status, 200);
      assert.equal(firstImage.headers.get("content-type"), "image/png");
      assert.equal(firstImage.headers.get("x-content-type-options"), "nosniff");
      assert.match(firstImage.headers.get("cache-control"), /max-age=3600/);
      assert.deepEqual(Buffer.from(await firstImage.arrayBuffer()), validPng);

      const invalidImage = await uploadImage(
        Buffer.from("MZ executable content"),
        "malware.png",
        "image/png"
      );
      assert.equal(invalidImage.status, 400);
      assert.equal(users.get(userBId).avatarFileName, firstFilename);

      const oversizedImage = await uploadImage(
        Buffer.alloc(2 * 1024 * 1024 + 1),
        "oversized.png",
        "image/png"
      );
      assert.equal(oversizedImage.status, 413);
      assert.match((await oversizedImage.json()).message, /2 MB/);

      const replacement = await uploadImage(
        validPng,
        "replacement.png",
        "image/png"
      );
      assert.equal(replacement.status, 200);
      const replacementData = await replacement.json();
      const replacementFilename = users.get(userBId).avatarFileName;
      uploadedFiles.add(replacementFilename);
      assert.notEqual(replacementFilename, firstFilename);
      await assert.rejects(
        fs.access(path.join(avatarDirectory, firstFilename)),
        { code: "ENOENT" }
      );

      const afterReload = await fetch(`${srv.baseUrl}${replacementData.imageUrl}`);
      assert.equal(afterReload.status, 200);
      assert.equal(afterReload.headers.get("content-type"), "image/png");
      assert.deepEqual(Buffer.from(await afterReload.arrayBuffer()), validPng);

      const missingCsrfRemove = await fetch(
        `${srv.baseUrl}/api/upload/avatar`,
        {
          method: "DELETE",
          headers: { Cookie: cookie },
        }
      );
      assert.equal(missingCsrfRemove.status, 403);
      assert.equal(users.get(userBId).avatarFileName, replacementFilename);

      const otherUserRemoval = await fetch(
        `${srv.baseUrl}/api/upload/avatar?userId=${userAId}`,
        {
          method: "DELETE",
          headers: {
            Cookie: cookie,
            "X-CSRF-Token": csrfToken,
          },
        }
      );
      assert.equal(otherUserRemoval.status, 403);
      assert.match(
        (await otherUserRemoval.json()).message,
        /another user's avatar/
      );
      assert.equal(users.get(userBId).avatarFileName, replacementFilename);
      assert.equal(users.get(userAId).avatarFileName, originalAvatar);

      const removeResponse = await fetch(`${srv.baseUrl}/api/upload/avatar`, {
        method: "DELETE",
        headers: {
          Cookie: cookie,
          "X-CSRF-Token": csrfToken,
        },
      });
      assert.equal(removeResponse.status, 200);
      assert.deepEqual(await removeResponse.json(), {
        success: true,
        message: "Avatar removed",
      });
      assert.equal(users.get(userBId).avatar, "");
      assert.equal(users.get(userAId).avatarFileName, originalAvatar);
      await assert.rejects(
        fs.access(path.join(avatarDirectory, replacementFilename)),
        { code: "ENOENT" }
      );

      const removeAgainResponse = await fetch(
        `${srv.baseUrl}/api/upload/avatar`,
        {
          method: "DELETE",
          headers: {
            Cookie: cookie,
            "X-CSRF-Token": csrfToken,
          },
        }
      );
      assert.equal(removeAgainResponse.status, 200);
      assert.deepEqual(await removeAgainResponse.json(), {
        success: true,
        message: "Avatar removed",
      });
    } finally {
      await srv.close();
      for (const filename of uploadedFiles) {
        try {
          await fs.unlink(path.join(avatarDirectory, filename));
        } catch (error) {
          if (error.code !== "ENOENT") throw error;
        }
      }
    }
  });

  it("rejects unknown CORS origins and allows allowlisted origins", async () => {
    const srv = await startTestServer();
    try {
      const evilRes = await fetch(`${srv.baseUrl}/`, {
        headers: { Origin: "https://evil-attacker.com" },
      });
      assert.equal(evilRes.status, 200);
      assert.equal(evilRes.headers.get("access-control-allow-origin"), null);
      assert.equal(evilRes.headers.get("access-control-allow-credentials"), null);

      const okRes = await fetch(`${srv.baseUrl}/`, {
        headers: { Origin: "http://localhost:5173" },
      });
      assert.equal(okRes.status, 200);
      assert.equal(
        okRes.headers.get("access-control-allow-origin"),
        "http://localhost:5173"
      );
      assert.equal(okRes.headers.get("access-control-allow-credentials"), "true");
      assert.match(
        okRes.headers.get("content-security-policy"),
        /media-src 'self' data:/
      );
      const vercelConfig = JSON.parse(
        await fs.readFile(
          path.join(__dirname, "../../frontend/vercel.json"),
          "utf8"
        )
      );
      const frontendCsp = vercelConfig.headers[0].headers.find(
        ({ key }) => key === "Content-Security-Policy"
      ).value;
      assert.match(frontendCsp, /media-src 'self' data:/);
    } finally {
      await srv.close();
    }
  });

  it("prevents BOLA: User B cannot delete/modify User A's alerts, wishlist items, or listings", async () => {
    const userAId = "507f1f77bcf86cd799439011";
    const userBId = "507f1f77bcf86cd799439022";
    const alertId = "507f1f77bcf86cd799439033";
    const wishlistId = "507f1f77bcf86cd799439044";
    const listingId = "507f1f77bcf86cd799439055";

    const sessionB = await createSession({ userId: userBId, mfaVerified: false });
    const tokenB = generateToken(userBId, {
      sid: sessionB.sid,
      role: "local_seller",
      mfaVerified: false,
    });

    User.findById = () => ({
      select: async () => ({
        _id: userBId,
        name: "User B",
        email: "userb@example.com",
        role: "local_seller",
        mfaEnabled: false,
      }),
    });

    PriceAlert.findById = async () => ({
      _id: alertId,
      user: userAId,
      deleteOne: async () => {
        throw new Error("Should not delete User A alert");
      },
    });

    Wishlist.findById = async () => ({
      _id: wishlistId,
      user: userAId,
      deleteOne: async () => {
        throw new Error("Should not delete User A wishlist");
      },
    });

    Listing.findById = async () => ({
      _id: listingId,
      seller: userAId,
      price: 1000,
      save: async () => {
        throw new Error("Should not modify User A listing");
      },
    });

    const srv = await startTestServer();
    try {
      const headers = {
        "Content-Type": "application/json",
        Cookie: `pricelens_access=${tokenB}; pricelens_csrf=csrfB`,
        "X-CSRF-Token": "csrfB",
      };

      const alertRes = await fetch(`${srv.baseUrl}/api/alerts/${alertId}`, {
        method: "DELETE",
        headers,
      });
      assert.equal(alertRes.status, 403);

      const priceAlertRes = await fetch(
        `${srv.baseUrl}/api/price-alerts/${alertId}`,
        { method: "DELETE", headers }
      );
      assert.equal(priceAlertRes.status, 403);

      const wishlistRes = await fetch(
        `${srv.baseUrl}/api/wishlist/${wishlistId}`,
        { method: "DELETE", headers }
      );
      assert.equal(wishlistRes.status, 403);

      const listingRes = await fetch(`${srv.baseUrl}/api/listings/${listingId}`, {
        method: "PUT",
        headers,
        body: JSON.stringify({ price: 900 }),
      });
      assert.equal(listingRes.status, 403);
    } finally {
      await srv.close();
    }
  });

  it("returns only the authenticated user's wishlist and alerts without requiring admin MFA", async () => {
    const userAId = "507f1f77bcf86cd799439011";
    const userBId = "507f1f77bcf86cd799439022";
    const session = await createSession({ userId: userAId, mfaVerified: false });
    const token = generateToken(userAId, { sid: session.sid, role: "buyer" });
    const userA = {
      _id: userAId,
      name: "User A",
      email: "usera@example.com",
      role: "buyer",
      mfaEnabled: true,
    };

    User.findById = () => ({
      select: async () => userA,
    });

    const wishlistItems = [
      { _id: "wishlist-a", user: userAId, product: { title: "A" } },
      { _id: "wishlist-b", user: userBId, product: { title: "B" } },
    ];
    Wishlist.find = (filter) => ({
      populate: async () =>
        wishlistItems.filter((item) => item.user === String(filter.user)),
    });

    const alerts = [
      { _id: "alert-a", user: userAId, product: { title: "A" } },
      { _id: "alert-b", user: userBId, product: { title: "B" } },
    ];
    PriceAlert.find = (filter) => ({
      populate() {
        return this;
      },
      sort: async () =>
        alerts.filter((alert) => alert.user === String(filter.user)),
    });

    const srv = await startTestServer();
    try {
      const headers = { Cookie: `pricelens_access=${token}` };
      const wishlistRes = await fetch(`${srv.baseUrl}/api/wishlist`, { headers });
      const alertsRes = await fetch(`${srv.baseUrl}/api/alerts/my-alerts`, {
        headers,
      });

      assert.equal(wishlistRes.status, 200);
      assert.equal(alertsRes.status, 200);
      assert.deepEqual(
        (await wishlistRes.json()).map(({ _id }) => _id),
        ["wishlist-a"]
      );
      assert.deepEqual(
        (await alertsRes.json()).map(({ _id }) => _id),
        ["alert-a"]
      );
    } finally {
      await srv.close();
    }
  });

  it("enforces TOTP MFA for admin accounts and supports single-use recovery codes", async () => {
    const secret = generateTotpSecret();
    const now = Date.now();
    const validCode = generateTotpCode(secret, now);
    assert.equal(verifyTotpCode(secret, validCode, { timeMs: now }), true);
    assert.equal(verifyTotpCode(secret, "000000", { timeMs: now }), false);

    // Single-use recovery codes
    const codes = generateRecoveryCodes(4);
    const hashed = codes.map(hashRecoveryCode);
    const firstUse = consumeRecoveryCode(codes[0], hashed);
    assert.equal(firstUse.matched, true);
    assert.equal(firstUse.remaining.length, 3);
    const secondUse = consumeRecoveryCode(codes[0], firstUse.remaining);
    assert.equal(secondUse.matched, false);

    let regularUserPassed = false;
    requireMfaVerified(
      {
        user: { role: "buyer", mfaEnabled: true },
        sessionMfaVerified: false,
      },
      {
        status() {
          throw new Error("Regular users must not be blocked by admin MFA");
        },
        json() {
          throw new Error("Regular users must not receive an MFA error");
        },
      },
      () => {
        regularUserPassed = true;
      }
    );
    assert.equal(regularUserPassed, true);

    // Admin without MFA enabled or without mfaVerified session is blocked from /api/admin/stats
    const adminId = "507f1f77bcf86cd799439077";
    const unverifiedSession = await createSession({
      userId: adminId,
      mfaVerified: false,
    });

    const unverifiedToken = generateToken(adminId, {
      sid: unverifiedSession.sid,
      role: "admin",
      mfaVerified: false,
    });

    User.findById = () => ({
      select: async () => ({
        _id: adminId,
        name: "Admin",
        email: "admin@example.com",
        role: "admin",
        mfaEnabled: false,
      }),
    });

    const srv = await startTestServer();
    try {
      const blockedSetup = await fetch(`${srv.baseUrl}/api/admin/stats`, {
        headers: { Cookie: `pricelens_access=${unverifiedToken}` },
      });
      assert.equal(blockedSetup.status, 403);

      // Admin with mfaEnabled=true and mfaVerified=true succeeds
      const verifiedSession = await createSession({
        userId: adminId,
        mfaVerified: true,
      });
      const verifiedToken = generateToken(adminId, {
        sid: verifiedSession.sid,
        role: "admin",
        mfaVerified: true,
      });
      User.findById = () => ({
        select: async () => ({
          _id: adminId,
          name: "Admin",
          email: "admin@example.com",
          role: "admin",
          mfaEnabled: true,
        }),
      });
      Product.countDocuments = async () => 1;
      Listing.countDocuments = async () => 2;
      User.countDocuments = async () => 3;
      PriceAlert.countDocuments = async () => 4;

      const allowed = await fetch(`${srv.baseUrl}/api/admin/stats`, {
        headers: { Cookie: `pricelens_access=${verifiedToken}` },
      });
      assert.equal(allowed.status, 200);
    } finally {
      await srv.close();
    }
  });

  it("accepts TOTP codes within one step and rejects reused login codes", async () => {
    const userId = "507f1f77bcf86cd799439088";
    const secret = generateTotpSecret();
    const now = Date.now();
    const currentStep = Math.floor(now / 30_000);

    for (const drift of [-1, 0, 1]) {
      const step = currentStep + drift;
      const code = generateTotpCode(secret, step * 30_000);
      assert.equal(
        getMatchingTotpStep(secret, code, { timeMs: currentStep * 30_000 }),
        step
      );
    }

    let lastUsedStep = null;
    const user = {
      _id: userId,
      role: "buyer",
      mfaEnabled: true,
      mfaSecret: secret,
      mfaRecoveryCodes: [],
    };
    User.findById = () => ({ select: async () => user });
    MfaTotpReplay.updateOne = async (filter, update) => {
      if (
        lastUsedStep === null ||
        lastUsedStep >= filter.lastUsedStep.$lt
      ) {
        return { modifiedCount: 0 };
      }
      lastUsedStep = update.$set.lastUsedStep;
      return { modifiedCount: 1 };
    };
    MfaTotpReplay.create = async (document) => {
      if (lastUsedStep !== null) {
        const duplicate = new Error("Duplicate replay record");
        duplicate.code = 11000;
        throw duplicate;
      }
      lastUsedStep = document.lastUsedStep;
      return document;
    };

    const challenge = generateMfaChallengeToken(userId);
    const code = generateTotpCode(secret);
    const srv = await startTestServer();
    try {
      let invalidCode;
      for (let candidate = 0; candidate < 1_000_000; candidate++) {
        const value = String(candidate).padStart(6, "0");
        if (!verifyTotpCode(secret, value)) {
          invalidCode = value;
          break;
        }
      }

      const verify = (verificationCode) =>
        fetch(`${srv.baseUrl}/api/auth/mfa/verify-login`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ mfaToken: challenge, code: verificationCode }),
        });

      const invalid = await verify(invalidCode);
      assert.equal(invalid.status, 401);
      assert.deepEqual(await invalid.json(), {
        message: "Invalid MFA verification code",
        code: "INVALID_MFA_CODE",
      });

      const accepted = await verify(code);
      assert.equal(accepted.status, 200);

      const replayed = await verify(code);
      assert.equal(replayed.status, 401);
      assert.deepEqual(await replayed.json(), {
        message: "Invalid MFA verification code",
        code: "INVALID_MFA_CODE",
      });
    } finally {
      await srv.close();
    }
  });

  it("blocks SSRF against private/loopback IPs, unapproved hosts, and cross-host redirects", async () => {
    assert.equal(isPrivateOrReservedIp("127.0.0.1"), true);
    assert.equal(isPrivateOrReservedIp("10.0.0.5"), true);
    assert.equal(isPrivateOrReservedIp("172.16.10.1"), true);
    assert.equal(isPrivateOrReservedIp("192.168.1.10"), true);
    assert.equal(isPrivateOrReservedIp("169.254.169.254"), true);
    assert.equal(isPrivateOrReservedIp("::1"), true);
    assert.equal(isPrivateOrReservedIp("fc00::1"), true);
    assert.equal(isPrivateOrReservedIp("::ffff:127.0.0.1"), true);
    assert.equal(isPrivateOrReservedIp("93.184.216.34"), false);

    // Unapproved host
    await assert.rejects(
      () =>
        validateScraperUrl(
          "http://169.254.169.254/latest/meta-data",
          SCRAPER_SELECTORS.amazon.allowedHosts
        ),
      (err) => err instanceof RedirectError
    );

    // Approved hostname resolving to loopback/private IP via DNS
    await assert.rejects(
      () =>
        validateScraperUrl(
          "https://www.amazon.in/dp/B0TEST",
          SCRAPER_SELECTORS.amazon.allowedHosts,
          {
            dnsLookup: async () => [{ address: "127.0.0.1", family: 4 }],
          }
        ),
      (err) => err instanceof RedirectError && /private or loopback/i.test(err.message)
    );

    // Redirect to another host is blocked
    await assert.rejects(
      () =>
        fetchHtmlWithSession(
          "https://www.amazon.in/dp/B0TEST",
          "amazon",
          SCRAPER_SELECTORS.amazon,
          {
            dnsLookup: async () => [{ address: "93.184.216.34", family: 4 }],
            fetchImpl: async () => ({
              status: 302,
              headers: {
                get: (h) =>
                  h.toLowerCase() === "location"
                    ? "https://internal.corp.local/secret"
                    : null,
              },
            }),
          }
        ),
      (err) => err instanceof RedirectError
    );
  });

  it("rejects invalid or stale HMAC webhook signatures and accepts valid ones", async () => {
    const express = require("express");
    const secret = "webhook_hmac_test_secret_123";
    const testApp = express();
    testApp.use(
      express.json({
        verify: (req, res, buf) => {
          req.rawBody = buf.toString("utf8");
        },
      })
    );
    testApp.post(
      "/webhook",
      verifyWebhookSignature({ getSecret: () => secret, toleranceSeconds: 300 }),
      (req, res) => res.status(200).json({ ok: true })
    );

    const body = JSON.stringify({ event: "price.alert" });
    const srv = await startTestServer(testApp);
    try {
      const nowSec = Math.floor(Date.now() / 1000);
      const validSig = crypto
        .createHmac("sha256", secret)
        .update(`${nowSec}.${body}`)
        .digest("hex");

      // Bad signature -> 401
      const badSigRes = await fetch(`${srv.baseUrl}/webhook`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-webhook-timestamp": String(nowSec),
          "x-webhook-signature": `v1=${"0".repeat(64)}`,
        },
        body,
      });
      assert.equal(badSigRes.status, 401);

      // Stale timestamp -> 401
      const staleTs = nowSec - 600;
      const staleSig = crypto
        .createHmac("sha256", secret)
        .update(`${staleTs}.${body}`)
        .digest("hex");
      const staleRes = await fetch(`${srv.baseUrl}/webhook`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-webhook-timestamp": String(staleTs),
          "x-webhook-signature": `v1=${staleSig}`,
        },
        body,
      });
      assert.equal(staleRes.status, 401);

      // Valid signature & timestamp -> 200
      const okRes = await fetch(`${srv.baseUrl}/webhook`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-webhook-timestamp": String(nowSec),
          "x-webhook-signature": `v1=${validSig}`,
        },
        body,
      });
      assert.equal(okRes.status, 200);
    } finally {
      await srv.close();
    }
  });

  it("redacts sensitive log fields, validates image signatures, escapes HTML, and rehashes weak passwords", async () => {
    const redactedStr = redactSensitiveString(
      "User alice@example.com sent Bearer abc.def.ghi pricelens_access=secret123"
    );
    assert.ok(!redactedStr.includes("alice@example.com"));
    assert.ok(!redactedStr.includes("abc.def.ghi"));
    assert.ok(!redactedStr.includes("secret123"));

    const redactedObj = redactSensitiveData({
      password: "mypassword",
      mfaCode: "123456",
      safeField: "ok",
    });
    assert.equal(redactedObj.password, "[REDACTED]");
    assert.equal(redactedObj.mfaCode, "[REDACTED]");
    assert.equal(redactedObj.safeField, "ok");

    // Upload magic bytes
    const validPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    const spoofedPng = Buffer.from("<svg onload=alert(1)></svg>");
    assert.equal(matchesMagicSignature(validPng, "image/png"), true);
    assert.equal(matchesMagicSignature(spoofedPng, "image/png"), false);

    // HTML escaping
    assert.equal(escapeHtml('<script>alert("x")</script>'), "&lt;script&gt;alert(&quot;x&quot;)&lt;&#x2F;script&gt;");

    // Transparent password rehash from legacy SHA-256 to bcrypt cost 12
    const sha256Legacy = crypto.createHash("sha256").update("mySecretPass1!").digest("hex");
    let saved = false;
    const legacyUser = {
      password: sha256Legacy,
      save: async () => {
        saved = true;
      },
    };
    const matched = await verifyAndRehashPassword("mySecretPass1!", legacyUser);
    assert.equal(matched, true);
    assert.equal(saved, true);
    assert.match(legacyUser.password, /^\$2[aby]\$12\$/);
  });
});
