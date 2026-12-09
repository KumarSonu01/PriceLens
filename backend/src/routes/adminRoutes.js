const express = require("express");

const router = express.Router();

const {
  protect,
  requireMfaVerified,
} = require("../middlewares/authMiddleware");
const authorizeRoles = require("../middlewares/roleMiddleware");
const validate = require("../middlewares/validateMiddleware");
const {
  importRateLimiter,
  scrapeRateLimiter,
} = require("../middlewares/rateLimitMiddleware");
const { importUrlSchema } = require("../validators/adminValidator");
const { objectIdParam } = require("../validators/commonValidator");

const {
  getAdminStats,
  importFlipkartProduct,
  importAmazonProduct,
  importZeptoProduct,
  importBlinkitProduct,
  refreshProductPrice,
} = require("../controllers/adminController");

router.get(
  "/stats",
  protect,
  authorizeRoles("admin"),
  requireMfaVerified,
  getAdminStats
);

router.post(
  "/import/flipkart",
  protect,
  authorizeRoles("admin"),
  requireMfaVerified,
  importRateLimiter,
  validate(importUrlSchema),
  importFlipkartProduct
);

router.post(
  "/import/amazon",
  protect,
  authorizeRoles("admin"),
  requireMfaVerified,
  importRateLimiter,
  validate(importUrlSchema),
  importAmazonProduct
);

router.post(
  "/import/zepto",
  protect,
  authorizeRoles("admin"),
  requireMfaVerified,
  importRateLimiter,
  validate(importUrlSchema),
  importZeptoProduct
);

router.post(
  "/import/blinkit",
  protect,
  authorizeRoles("admin"),
  requireMfaVerified,
  importRateLimiter,
  validate(importUrlSchema),
  importBlinkitProduct
);

router.post(
  "/refresh-product/:id",
  protect,
  authorizeRoles("admin"),
  requireMfaVerified,
  scrapeRateLimiter,
  validate({ params: objectIdParam("id") }),
  refreshProductPrice
);

module.exports = router;
