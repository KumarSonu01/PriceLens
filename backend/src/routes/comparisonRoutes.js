const express = require("express");

const router = express.Router();

const validate = require("../middlewares/validateMiddleware");
const { compareQuerySchema } = require("../validators/comparisonValidator");
const { compareProducts } = require("../controllers/comparisonController");

router.get("/", validate({ query: compareQuerySchema }), compareProducts);

module.exports = router;
