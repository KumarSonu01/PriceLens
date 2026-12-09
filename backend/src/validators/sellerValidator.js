const Joi = require("joi");

const sellerSchema = Joi.object({
  shopName: Joi.string().trim().min(2).max(150).required(),
  shopDescription: Joi.string().trim().max(2000).allow("").default(""),
  phone: Joi.string().trim().min(5).max(30).required(),
  address: Joi.string().trim().min(3).max(300).required(),
  city: Joi.string().trim().min(2).max(100).required(),
  storeLink: Joi.string()
    .uri({ scheme: ["http", "https"] })
    .max(2048)
    .allow("")
    .default(""),
});

const updateSellerSchema = Joi.object({
  shopName: Joi.string().trim().min(2).max(150),
  shopDescription: Joi.string().trim().max(2000).allow(""),
  phone: Joi.string().trim().min(5).max(30),
  address: Joi.string().trim().min(3).max(300),
  city: Joi.string().trim().min(2).max(100),
  storeLink: Joi.string().uri({ scheme: ["http", "https"] }).max(2048).allow(""),
}).min(1);

module.exports = {
  sellerSchema,
  updateSellerSchema,
};
