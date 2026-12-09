const express = require("express");
const cors = require("cors");
const cookieParser = require("cookie-parser");
const morgan = require("morgan");

const { installLoggerFilter } = require("./utils/logger");
const {
  assertStartupSecurityConfig,
  getAllowedOrigins,
} = require("./config/securityConfig");

installLoggerFilter();
assertStartupSecurityConfig();

const securityHeaders = require("./middlewares/securityHeadersMiddleware");
const sanitizeInputs = require("./middlewares/sanitizeMiddleware");
const { csrfProtection } = require("./middlewares/csrfMiddleware");
const {
  protect,
  requireMfaVerified,
} = require("./middlewares/authMiddleware");
const authorizeRoles = require("./middlewares/roleMiddleware");

const authRoutes = require("./routes/authRoutes");
const sellerRoutes = require("./routes/sellerRoutes");
const productRoutes = require("./routes/productRoutes");
const listingRoutes = require("./routes/listingRoutes");
const adminRoutes = require("./routes/adminRoutes");
const reviewRoutes = require("./routes/reviewRoutes");
const priceAlertRoutes = require("./routes/priceAlertRoutes");
const wishlistRoutes = require("./routes/wishlistRoutes");
const uploadRoutes = require("./routes/uploadRoutes");
const userRoutes = require("./routes/userRoutes");
const alertRoutes = require("./routes/alertRoutes");
const comparisonRoutes = require("./routes/comparisonRoutes");
const priceHistoryRoutes = require("./routes/priceHistoryRoutes");

const checkPriceAlerts = require("./jobs/checkPriceAlerts");
const { notFound, errorHandler } = require("./middlewares/errorMiddleware");

const app = express();

app.set("trust proxy", 1);
app.disable("x-powered-by");

// ==========================================
// CORS (Explicit allowlist before all routes, no wildcard with credentials)
// ==========================================
app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) {
        return callback(null, true);
      }
      const allowedOrigins = getAllowedOrigins();
      if (allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      // Return false so unknown origins receive no CORS headers without throwing an error
      return callback(null, false);
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-CSRF-Token"],
  })
);

// ==========================================
// SECURITY HEADERS
// ==========================================
app.use(securityHeaders);

// ==========================================
// MIDDLEWARE
// ==========================================
app.use(
  express.json({
    limit: "1mb",
    verify: (req, res, buf) => {
      req.rawBody = buf.toString("utf8");
    },
  })
);
app.use(cookieParser());
app.use(sanitizeInputs);

if (process.env.NODE_ENV !== "test") {
  app.use(morgan("dev"));
}

// ==========================================
// CSRF PROTECTION (for cookie-authenticated state changes)
// ==========================================
app.use("/api", csrfProtection);

// ==========================================
// ROOT
// ==========================================
app.get("/", (req, res) => {
  res.send("PriceLens API Running");
});

// ==========================================
// API ROUTES
// ==========================================
app.use("/api/auth", authRoutes);
app.use("/api/sellers", sellerRoutes);
app.use("/api/products", productRoutes);
app.use("/api/listings", listingRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/reviews", reviewRoutes);
app.use("/api/price-alerts", priceAlertRoutes);
app.use("/api/wishlist", wishlistRoutes);
app.use("/api/upload", uploadRoutes);
app.use("/api/users", userRoutes);
app.use("/api/alerts", alertRoutes);
app.use("/api/comparison", comparisonRoutes);
app.use("/api/price-history", priceHistoryRoutes);

// ==========================================
// ADMIN PRICE ALERT TRIGGER ROUTE
// ==========================================
app.get(
  "/api/test-price-alerts",
  protect,
  authorizeRoles("admin"),
  requireMfaVerified,
  async (req, res) => {
    try {
      console.log("Manual price alert check started...");
      await checkPriceAlerts();
      res.status(200).json({
        success: true,
        message: "Price alerts checked successfully",
      });
    } catch (error) {
      console.error("Manual price alert check failed:", error.message);
      res.status(500).json({
        success: false,
        message: "Price alert check failed",
      });
    }
  }
);

// ==========================================
// ERROR HANDLING
// ==========================================
app.use(notFound);
app.use(errorHandler);

module.exports = app;
