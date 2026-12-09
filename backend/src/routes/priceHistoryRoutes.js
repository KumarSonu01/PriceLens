const express = require("express");

const validate = require("../middlewares/validateMiddleware");
const { objectIdParam } = require("../validators/commonValidator");
const { getPriceHistory } = require("../controllers/priceHistoryController");

const router = express.Router();

router.get(
  "/:productId",
  validate({ params: objectIdParam("productId") }),
  getPriceHistory
);

module.exports = router;
