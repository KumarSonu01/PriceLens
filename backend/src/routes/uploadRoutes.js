const express = require("express");

const router = express.Router();

const {
  uploadAvatarFile,
  validateImageFileSignature,
} = require("../middlewares/uploadMiddleware");
const { protect } = require("../middlewares/authMiddleware");
const {
  uploadAvatar,
  removeAvatar,
} = require("../controllers/uploadController");

router.post(
  "/avatar",
  protect,
  uploadAvatarFile,
  validateImageFileSignature,
  uploadAvatar
);

router.delete("/avatar", protect, removeAvatar);

module.exports = router;
