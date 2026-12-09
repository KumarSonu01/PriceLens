const crypto = require("crypto");
const multer = require("multer");

const MIME_EXTENSIONS = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
};

const DEFAULT_MAX_UPLOAD_SIZE_BYTES = 2 * 1024 * 1024;
const configuredMaxUploadSize = Number(process.env.AVATAR_MAX_FILE_SIZE_BYTES);
const MAX_UPLOAD_SIZE_BYTES =
  Number.isSafeInteger(configuredMaxUploadSize) && configuredMaxUploadSize > 0
    ? configuredMaxUploadSize
    : DEFAULT_MAX_UPLOAD_SIZE_BYTES;

const formatFileSize = (bytes) => {
  if (bytes % (1024 * 1024) === 0) {
    return `${bytes / (1024 * 1024)} MB`;
  }
  if (bytes % 1024 === 0) {
    return `${bytes / 1024} KB`;
  }
  return `${bytes} bytes`;
};

const matchesMagicSignature = (buffer, mimeType) => {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return false;

  if (mimeType === "image/jpeg") {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }

  if (mimeType === "image/png") {
    return (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47 &&
      buffer[4] === 0x0d &&
      buffer[5] === 0x0a &&
      buffer[6] === 0x1a &&
      buffer[7] === 0x0a
    );
  }

  if (mimeType === "image/webp") {
    return (
      buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
      buffer.subarray(8, 12).toString("ascii") === "WEBP"
    );
  }

  return false;
};

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_UPLOAD_SIZE_BYTES,
    files: 1,
  },
  fileFilter: (req, file, callback) => {
    if (!Object.hasOwn(MIME_EXTENSIONS, file.mimetype)) {
      const error = new Error(
        "Invalid image type. Only JPEG, PNG, and WebP files are allowed."
      );
      error.statusCode = 400;
      return callback(error);
    }

    return callback(null, true);
  },
});

const uploadAvatarFile = (req, res, next) => {
  upload.single("image")(req, res, (error) => {
    if (error?.code === "LIMIT_FILE_SIZE") {
      error.statusCode = 413;
      error.message = `Image exceeds the ${formatFileSize(
        MAX_UPLOAD_SIZE_BYTES
      )} upload limit.`;
    } else if (error instanceof multer.MulterError) {
      error.statusCode = 400;
    }
    next(error);
  });
};

const validateImageFileSignature = (req, res, next) => {
  if (!req.file) {
    return res.status(400).json({ message: "No image uploaded" });
  }

  if (!matchesMagicSignature(req.file.buffer, req.file.mimetype)) {
    return res.status(400).json({
      message: "File content does not match a supported image signature.",
    });
  }

  const extension = MIME_EXTENSIONS[req.file.mimetype];
  req.file.safeFilename = `${crypto.randomBytes(16).toString("hex")}${extension}`;
  next();
};

module.exports = upload;
module.exports.upload = upload;
module.exports.uploadAvatarFile = uploadAvatarFile;
module.exports.validateImageFileSignature = validateImageFileSignature;
module.exports.matchesMagicSignature = matchesMagicSignature;
