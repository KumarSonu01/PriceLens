const express = require("express");

const router = express.Router();

const {
  protect,
  requireMfaVerified,
} = require("../middlewares/authMiddleware");
const validate = require("../middlewares/validateMiddleware");
const { createReviewSchema } = require("../validators/reviewValidator");
const { objectIdParam } = require("../validators/commonValidator");

const {
  createReview,
  getProductReviews,
  deleteReview,
} = require("../controllers/reviewController");

router.post(
  "/",
  protect,
  requireMfaVerified,
  validate(createReviewSchema),
  createReview
);

router.get(
  "/product/:productId",
  validate({ params: objectIdParam("productId") }),
  getProductReviews
);

router.delete(
  "/:id",
  protect,
  requireMfaVerified,
  validate({ params: objectIdParam("id") }),
  deleteReview
);

module.exports = router;
