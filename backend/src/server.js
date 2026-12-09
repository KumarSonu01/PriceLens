require("dotenv").config();

const { installLoggerFilter } = require("./utils/logger");
const { assertStartupSecurityConfig } = require("./config/securityConfig");

installLoggerFilter();
assertStartupSecurityConfig();

const app = require("./app");
const connectDB = require("./config/db");
const startPriceRefreshJob = require("./jobs/priceRefreshJob");

// ==========================================
// DATABASE
// ==========================================
connectDB();

// ==========================================
// PORT
// ==========================================
const PORT = process.env.PORT || 5000;

// ==========================================
// SERVER
// ==========================================
app.listen(PORT, "0.0.0.0", () => {
  console.log(`Server running on port ${PORT}`);
  startPriceRefreshJob();
});
