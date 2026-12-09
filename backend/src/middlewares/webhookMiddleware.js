const crypto = require("crypto");

const verifyWebhookSignature = ({
  secretEnvVar = "WEBHOOK_SECRET",
  signatureHeader = "x-webhook-signature",
  timestampHeader = "x-webhook-timestamp",
  toleranceSeconds = 300,
  getSecret,
} = {}) => {
  return (req, res, next) => {
    const secret =
      typeof getSecret === "function"
        ? getSecret()
        : process.env[secretEnvVar];

    if (!secret) {
      return res.status(500).json({
        message: "Webhook verification secret is not configured",
      });
    }

    const rawSignature = req.get(signatureHeader);
    const rawTimestamp = req.get(timestampHeader);

    if (!rawSignature || !rawTimestamp) {
      return res.status(401).json({
        message: "Missing webhook signature or timestamp",
      });
    }

    const parsedTs = Number(rawTimestamp);
    if (!Number.isFinite(parsedTs) || parsedTs <= 0) {
      return res.status(401).json({
        message: "Invalid webhook timestamp",
      });
    }

    // Normalize ms vs seconds timestamps
    const tsSeconds = parsedTs > 1e12 ? Math.floor(parsedTs / 1000) : parsedTs;
    const nowSeconds = Math.floor(Date.now() / 1000);

    if (Math.abs(nowSeconds - tsSeconds) > toleranceSeconds) {
      return res.status(401).json({
        message: "Webhook timestamp is stale or outside tolerance window",
      });
    }

    const payloadString =
      typeof req.rawBody === "string"
        ? req.rawBody
        : Buffer.isBuffer(req.rawBody)
        ? req.rawBody.toString("utf8")
        : JSON.stringify(req.body ?? {});

    const expectedHex = crypto
      .createHmac("sha256", secret)
      .update(`${rawTimestamp}.${payloadString}`)
      .digest("hex");

    const normalizedSig = String(rawSignature).replace(/^v1=/i, "").trim();

    const sigBuf = Buffer.from(normalizedSig, "utf8");
    const expectedBuf = Buffer.from(expectedHex, "utf8");

    if (
      sigBuf.length !== expectedBuf.length ||
      !crypto.timingSafeEqual(sigBuf, expectedBuf)
    ) {
      return res.status(401).json({
        message: "Invalid webhook signature",
      });
    }

    return next();
  };
};

module.exports = {
  verifyWebhookSignature,
};
