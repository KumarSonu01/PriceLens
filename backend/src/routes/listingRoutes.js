const express = require("express");

const router = express.Router();

const authorizeRoles = require("../middlewares/roleMiddleware");
const {
  protect,
  requireMfaVerified,
} = require("../middlewares/authMiddleware");
const validate = require("../middlewares/validateMiddleware");
const {
  listingSchema,
  updateListingSchema,
} = require("../validators/listingValidator");
const { objectIdParam } = require("../validators/commonValidator");

const {
  createListing,
  getProductListings,
  getSellerListings,
  getSellerStats,
  getAllListings,
  updateListing,
  deleteListing,
} = require("../controllers/listingController");

router.post(
  "/",
  protect,
  authorizeRoles("local_seller"),
  requireMfaVerified,
  validate(listingSchema),
  createListing
);

router.get(
  "/my-listings",
  protect,
  authorizeRoles("local_seller"),
  requireMfaVerified,
  getSellerListings
);

router.get(
  "/seller/stats",
  protect,
  authorizeRoles("local_seller"),
  requireMfaVerified,
  getSellerStats
);

router.get(
  "/admin/all",
  protect,
  authorizeRoles("admin"),
  requireMfaVerified,
  getAllListings
);

router.get(
  "/product/:productId",
  validate({ params: objectIdParam("productId") }),
  getProductListings
);

router.put(
  "/:id",
  protect,
  authorizeRoles("local_seller"),
  requireMfaVerified,
  validate({ params: objectIdParam("id"), body: updateListingSchema }),
  updateListing
);

router.delete(
  "/:id",
  protect,
  authorizeRoles("local_seller", "admin"),
  requireMfaVerified,
  validate({ params: objectIdParam("id") }),
  deleteListing
);

module.exports = router;
