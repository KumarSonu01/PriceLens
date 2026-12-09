const express = require("express");

const router = express.Router();

const { protect } = require("../middlewares/authMiddleware");
const validate = require("../middlewares/validateMiddleware");
const { addWishlistSchema } = require("../validators/wishlistValidator");
const { objectIdParam } = require("../validators/commonValidator");

const {
  addToWishlist,
  getWishlist,
  checkWishlist,
  removeFromWishlist,
} = require("../controllers/wishlistController");

router.post(
  "/",
  protect,
  validate(addWishlistSchema),
  addToWishlist
);

router.get("/", protect, getWishlist);

router.get(
  "/check/:productId",
  protect,
  validate({ params: objectIdParam("productId") }),
  checkWishlist
);

router.delete(
  "/:id",
  protect,
  validate({ params: objectIdParam("id") }),
  removeFromWishlist
);

module.exports = router;
