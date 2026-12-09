const crypto = require("crypto");
const { getJwtSecret } = require("../config/securityConfig");

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

const base32Encode = (buffer) => {
  let bits = 0;
  let value = 0;
  let output = "";
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
};

const base32Decode = (input) => {
  const cleaned = String(input || "")
    .toUpperCase()
    .replace(/=+$/g, "")
    .replace(/[^A-Z2-7]/g, "");
  let bits = 0;
  let value = 0;
  const bytes = [];
  for (const char of cleaned) {
    const idx = BASE32_ALPHABET.indexOf(char);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
};

const generateTotpSecret = () => base32Encode(crypto.randomBytes(20));

const generateTotpCode = (secret, timeMs = Date.now(), stepSeconds = 30) => {
  const key = base32Decode(secret);
  const counter = Math.floor(timeMs / 1000 / stepSeconds);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(BigInt(counter));

  const hmac = crypto.createHmac("sha1", key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);

  return String(binary % 1_000_000).padStart(6, "0");
};

const getMatchingTotpStep = (
  secret,
  code,
  { window = 1, timeMs = Date.now(), stepSeconds = 30 } = {}
) => {
  const normalized = String(code || "").replace(/\s+/g, "");
  if (!/^\d{6}$/.test(normalized) || !secret) return null;

  const targetBuf = Buffer.from(normalized, "utf8");
  const currentStep = Math.floor(timeMs / 1000 / stepSeconds);
  for (let drift = -window; drift <= window; drift++) {
    const candidateStep = currentStep + drift;
    const candidate = generateTotpCode(
      secret,
      candidateStep * stepSeconds * 1000,
      stepSeconds
    );
    const candidateBuf = Buffer.from(candidate, "utf8");
    if (
      candidateBuf.length === targetBuf.length &&
      crypto.timingSafeEqual(candidateBuf, targetBuf)
    ) {
      return candidateStep;
    }
  }
  return null;
};

const verifyTotpCode = (secret, code, options) =>
  getMatchingTotpStep(secret, code, options) !== null;

const buildOtpAuthUri = ({ secret, email, issuer = "PriceLens" }) => {
  const label = encodeURIComponent(`${issuer}:${email}`);
  const params = new URLSearchParams({
    secret,
    issuer,
    algorithm: "SHA1",
    digits: "6",
    period: "30",
  });
  return `otpauth://totp/${label}?${params.toString()}`;
};

const getEncryptionKey = () => {
  const base = process.env.MFA_ENCRYPTION_KEY || getJwtSecret();
  return crypto.createHash("sha256").update(base).digest();
};

const encryptSecret = (plaintext) => {
  if (!plaintext) return "";
  const iv = crypto.randomBytes(12);
  const key = getEncryptionKey();
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${tag.toString("hex")}:${encrypted.toString("hex")}`;
};

const decryptSecret = (stored) => {
  if (!stored) return "";
  const parts = String(stored).split(":");
  if (parts.length !== 3) return stored; // fallback if legacy unencrypted
  const [ivHex, tagHex, encHex] = parts;
  const key = getEncryptionKey();
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(ivHex, "hex")
  );
  decipher.setAuthTag(Buffer.from(tagHex, "hex"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(encHex, "hex")),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
};

const generateRecoveryCodes = (count = 8) => {
  const codes = [];
  for (let i = 0; i < count; i++) {
    const raw = crypto.randomBytes(5).toString("hex").toUpperCase();
    codes.push(`${raw.slice(0, 5)}-${raw.slice(5)}`);
  }
  return codes;
};

const hashRecoveryCode = (code) => {
  const normalized = String(code || "").trim().toUpperCase();
  return crypto.createHash("sha256").update(normalized).digest("hex");
};

const consumeRecoveryCode = (code, hashedList = []) => {
  const targetHash = Buffer.from(hashRecoveryCode(code), "utf8");
  for (let i = 0; i < hashedList.length; i++) {
    const itemBuf = Buffer.from(String(hashedList[i] || ""), "utf8");
    if (
      itemBuf.length === targetHash.length &&
      crypto.timingSafeEqual(itemBuf, targetHash)
    ) {
      const remaining = [...hashedList];
      remaining.splice(i, 1);
      return { matched: true, remaining };
    }
  }
  return { matched: false, remaining: hashedList };
};

module.exports = {
  generateTotpSecret,
  generateTotpCode,
  getMatchingTotpStep,
  verifyTotpCode,
  buildOtpAuthUri,
  encryptSecret,
  decryptSecret,
  generateRecoveryCodes,
  hashRecoveryCode,
  consumeRecoveryCode,
};
