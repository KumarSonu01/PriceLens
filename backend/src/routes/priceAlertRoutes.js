const express = require("express");

const router = express.Router();

const { protect } = require("../middlewares/authMiddleware");
const validate = require("../middlewares/validateMiddleware");
const { createAlertSchema } = require("../validators/alertValidator");
const { objectIdParam } = require("../validators/commonValidator");

const {
  createPriceAlert,
  getUserAlerts,
  deletePriceAlert,
} = require("../controllers/priceAlertController");

router.post(
  "/",
  protect,
  validate(createAlertSchema),
  createPriceAlert
);

router.get("/my-alerts", protect, getUserAlerts);

router.delete(
  "/:id",
  protect,
  validate({ params: objectIdParam("id") }),
  deletePriceAlert
);

module.exports = router;
