const jwt = require("jsonwebtoken");
const { getJwtSecret, getJwtConfig } = require("../config/securityConfig");

const generateToken = (id, extra = {}) => {
  const secret = getJwtSecret();
  const { algorithm, issuer, audience, accessExpiresIn } = getJwtConfig();
  return jwt.sign(
    { id, ...extra },
    secret,
    {
      algorithm,
      expiresIn: accessExpiresIn,
      issuer,
      audience,
    }
  );
};

const generateMfaChallengeToken = (id) => {
  const secret = getJwtSecret();
  const { algorithm, issuer, audience, mfaExpiresIn } = getJwtConfig();
  return jwt.sign(
    { id, purpose: "mfa_login" },
    secret,
    {
      algorithm,
      expiresIn: mfaExpiresIn,
      issuer,
      audience,
    }
  );
};

const verifyAccessToken = (token) => {
  const secret = getJwtSecret();
  const { algorithm, issuer, audience } = getJwtConfig();
  return jwt.verify(token, secret, {
    algorithms: [algorithm],
    issuer,
    audience,
  });
};

const verifyMfaChallengeToken = (token) => {
  const decoded = verifyAccessToken(token);
  if (decoded?.purpose !== "mfa_login") {
    throw new Error("Invalid MFA challenge token");
  }
  return decoded;
};

module.exports = generateToken;
module.exports.generateToken = generateToken;
module.exports.generateMfaChallengeToken = generateMfaChallengeToken;
module.exports.verifyAccessToken = verifyAccessToken;
module.exports.verifyMfaChallengeToken = verifyMfaChallengeToken;
