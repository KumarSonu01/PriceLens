const express = require("express");

const router = express.Router();

const { protect } = require("../middlewares/authMiddleware");
const validate = require("../middlewares/validateMiddleware");
const { createAlertSchema } = require("../validators/alertValidator");
const { objectIdParam } = require("../validators/commonValidator");

const {
  createAlert,
  getMyAlerts,
  deleteAlert,
} = require("../controllers/alertController");

router.post(
  "/",
  protect,
  validate(createAlertSchema),
  createAlert
);

router.get("/my-alerts", protect, getMyAlerts);

router.delete(
  "/:id",
  protect,
  validate({ params: objectIdParam("id") }),
  deleteAlert
);

module.exports = router;
