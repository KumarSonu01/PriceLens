const fs = require("fs/promises");
const path = require("path");
const asyncHandler = require("../middlewares/asyncHandler");
const User = require("../models/User");
const getUserId = require("../utils/getUserId");

const AVATAR_DIRECTORY = path.resolve(__dirname, "../../uploads/avatars");
const STORED_AVATAR_FILENAME = /^[a-f0-9]{32}\.(jpg|png|webp)$/;
const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

const removeStoredAvatar = async (filename) => {
  if (!filename) return;
  if (!STORED_AVATAR_FILENAME.test(filename)) {
    throw new Error("Stored avatar filename is invalid");
  }

  try {
    await fs.unlink(path.join(AVATAR_DIRECTORY, filename));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
};

const uploadAvatar = asyncHandler(async (req, res) => {
  if (!req.file) {
    res.status(400);
    throw new Error("No image uploaded");
  }

  const user = await User.findById(req.user._id).select(
    "+avatarFileName +avatarMimeType"
  );
  if (!user) {
    res.status(404);
    throw new Error("User not found");
  }

  const filename = req.file.safeFilename;
  await fs.mkdir(AVATAR_DIRECTORY, { recursive: true });
  await fs.writeFile(path.join(AVATAR_DIRECTORY, filename), req.file.buffer, {
    flag: "wx",
    mode: 0o600,
  });

  const previousFilename = user.avatarFileName;
  user.avatarFileName = filename;
  user.avatarMimeType = req.file.mimetype;
  user.avatar = `/api/users/${user._id}/avatar?v=${filename}`;

  try {
    await user.save();
  } catch (error) {
    try {
      await removeStoredAvatar(filename);
    } catch (cleanupError) {
      console.error("Avatar upload rollback failed:", cleanupError.message);
    }
    throw error;
  }

  await removeStoredAvatar(previousFilename);
  res.status(200).json({ imageUrl: user.avatar });
});

const removeAvatar = asyncHandler(async (req, res) => {
  const requestedUserId = req.params.id || req.query.userId || req.body?.userId;
  const authenticatedUserId = getUserId(req);
  if (
    requestedUserId &&
    String(requestedUserId) !== String(authenticatedUserId)
  ) {
    res.status(403);
    throw new Error("Not authorized to remove another user's avatar");
  }

  const user = await User.findById(authenticatedUserId).select(
    "+avatarFileName +avatarMimeType"
  );
  if (!user) {
    res.status(404);
    throw new Error("User not found");
  }

  const previousFilename = user.avatarFileName;
  user.avatar = "";
  user.avatarFileName = "";
  user.avatarMimeType = "";
  await user.save();
  await removeStoredAvatar(previousFilename);

  res.status(200).json({
    success: true,
    message: "Avatar removed",
  });
});

const getUserAvatar = asyncHandler(async (req, res) => {
  const user = await User.findById(req.params.id).select(
    "+avatarFileName +avatarMimeType"
  );
  if (
    !user ||
    !STORED_AVATAR_FILENAME.test(user.avatarFileName || "") ||
    !ALLOWED_MIME_TYPES.has(user.avatarMimeType)
  ) {
    res.status(404);
    throw new Error("Avatar not found");
  }

  let image;
  try {
    image = await fs.readFile(
      path.join(AVATAR_DIRECTORY, user.avatarFileName)
    );
  } catch (error) {
    if (error.code === "ENOENT") {
      res.status(404);
      throw new Error("Avatar image not found");
    }
    throw error;
  }

  res.set({
    "Content-Type": user.avatarMimeType,
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "public, max-age=3600",
  });
  res.status(200).send(image);
});

module.exports = {
  uploadAvatar,
  removeAvatar,
  getUserAvatar,
};
