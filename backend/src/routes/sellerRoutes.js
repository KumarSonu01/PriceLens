const express = require("express");

const {
  createSellerProfile,
  getSellerProfile,
  updateSellerProfile,
} = require("../controllers/sellerController");

const {
  protect,
  requireMfaVerified,
} = require("../middlewares/authMiddleware");
const validate = require("../middlewares/validateMiddleware");
const {
  sellerSchema,
  updateSellerSchema,
} = require("../validators/sellerValidator");

const router = express.Router();

router.post(
  "/",
  protect,
  requireMfaVerified,
  validate(sellerSchema),
  createSellerProfile
);

router.get("/profile", protect, requireMfaVerified, getSellerProfile);

router.put(
  "/profile",
  protect,
  requireMfaVerified,
  validate(updateSellerSchema),
  updateSellerProfile
);

module.exports = router;
