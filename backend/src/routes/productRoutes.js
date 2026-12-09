const express = require("express");

const router = express.Router();

const {
  protect,
  requireMfaVerified,
} = require("../middlewares/authMiddleware");
const authorizeRoles = require("../middlewares/roleMiddleware");
const validate = require("../middlewares/validateMiddleware");
const {
  productSchema,
  updateProductSchema,
  productQuerySchema,
} = require("../validators/productValidator");
const { objectIdParam } = require("../validators/commonValidator");

const {
  createProduct,
  getProducts,
  getSingleProduct,
  getPriceHistory,
  getRelatedProducts,
  deleteProduct,
  updateProduct,
} = require("../controllers/productController");

/* Public Routes */

router.get("/", validate({ query: productQuerySchema }), getProducts);

router.get(
  "/:id/price-history",
  validate({ params: objectIdParam("id") }),
  getPriceHistory
);

router.get(
  "/:id/related",
  validate({ params: objectIdParam("id") }),
  getRelatedProducts
);

router.get(
  "/:id",
  validate({ params: objectIdParam("id") }),
  getSingleProduct
);

/* Admin Routes */

router.post(
  "/",
  protect,
  authorizeRoles("admin"),
  requireMfaVerified,
  validate(productSchema),
  createProduct
);

router.put(
  "/:id",
  protect,
  authorizeRoles("admin"),
  requireMfaVerified,
  validate({ params: objectIdParam("id"), body: updateProductSchema }),
  updateProduct
);

router.delete(
  "/:id",
  protect,
  authorizeRoles("admin"),
  requireMfaVerified,
  validate({ params: objectIdParam("id") }),
  deleteProduct
);

module.exports = router;
