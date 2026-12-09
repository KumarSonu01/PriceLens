const express = require("express");
const validate = require("../middlewares/validateMiddleware");
const { objectIdParam } = require("../validators/commonValidator");
const { getUserAvatar } = require("../controllers/uploadController");

const router = express.Router();

router.get(
  "/:id/avatar",
  validate({ params: objectIdParam("id") }),
  getUserAvatar
);

module.exports = router;
