const mongoose = require("mongoose");

const mfaTotpReplaySchema = new mongoose.Schema(
  {
    lastUsedStep: {
      type: Number,
      required: true,
    },
  },
  {
    timestamps: true,
    collection: "mfa_totp_replays",
  }
);

module.exports = mongoose.model("MfaTotpReplay", mfaTotpReplaySchema);
