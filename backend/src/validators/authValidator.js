const Joi = require("joi");

const registerSchema = Joi.object({
  name: Joi.string().trim().min(2).max(100).required(),
  email: Joi.string().trim().email().max(254).required(),
  password: Joi.string().min(6).max(128).required(),
  role: Joi.string().valid("buyer", "local_seller", "admin"),
  avatar: Joi.string().uri({ scheme: ["http", "https"] }).allow(""),
  adminSecretKey: Joi.string().max(256).allow(""),
  shopName: Joi.string().trim().max(150).allow(""),
  shopAddress: Joi.string().trim().max(300).allow(""),
  city: Joi.string().trim().max(100).allow(""),
  phone: Joi.string().trim().max(30).allow(""),
  deliveryRadius: Joi.alternatives()
    .try(Joi.string().max(20), Joi.number().min(0).max(500))
    .allow(""),
});

const loginSchema = Joi.object({
  email: Joi.string().trim().email().max(254).required(),
  password: Joi.string().min(1).max(128).required(),
});

const updateProfileSchema = Joi.object({
  avatar: Joi.string().uri({ scheme: ["http", "https"] }).allow("").required(),
});

const mfaVerifySetupSchema = Joi.object({
  code: Joi.string()
    .trim()
    .pattern(/^\d{6}$/)
    .required()
    .messages({ "string.pattern.base": "TOTP code must be 6 digits" }),
});

const mfaLoginSchema = Joi.object({
  mfaToken: Joi.string().min(10).required(),
  code: Joi.string().trim().pattern(/^\d{6}$/),
  recoveryCode: Joi.string().trim().min(6).max(32),
}).or("code", "recoveryCode");

const mfaDisableSchema = Joi.object({
  password: Joi.string().min(1).max(128).required(),
  code: Joi.string().trim().pattern(/^\d{6}$/),
  recoveryCode: Joi.string().trim().min(6).max(32),
}).or("code", "recoveryCode");

module.exports = {
  registerSchema,
  loginSchema,
  updateProfileSchema,
  mfaVerifySetupSchema,
  mfaLoginSchema,
  mfaDisableSchema,
};
