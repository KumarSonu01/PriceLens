const Joi = require("joi");

const productSchema = Joi.object({
  title: Joi.string().trim().min(1).max(300).required(),
  brand: Joi.string().trim().min(1).max(120).required(),
  category: Joi.string().trim().min(1).max(120).required(),
  description: Joi.string().max(10000).allow(""),
  specifications: Joi.object().max(100),
  features: Joi.array().items(Joi.string().max(500)).max(50),
  images: Joi.array().items(Joi.string().uri({ scheme: ["http", "https"] }).max(2048)).max(20),
});

const updateProductSchema = Joi.object({
  title: Joi.string().trim().min(1).max(300),
  brand: Joi.string().trim().min(1).max(120),
  category: Joi.string().trim().min(1).max(120),
  description: Joi.string().max(10000).allow(""),
  specifications: Joi.object().max(100),
  features: Joi.array().items(Joi.string().max(500)).max(50),
  images: Joi.array().items(Joi.string().uri({ scheme: ["http", "https"] }).max(2048)).max(20),
}).min(1);

const productQuerySchema = Joi.object({
  keyword: Joi.string().trim().max(100).allow(""),
  category: Joi.string().trim().max(100).allow(""),
  brand: Joi.string().trim().max(100).allow(""),
  sort: Joi.string().valid("latest", "rating", "priceLow", "priceHigh", ""),
  page: Joi.number().integer().min(1).max(1000).default(1),
  limit: Joi.number().integer().min(1).max(100).default(10),
});

module.exports = {
  productSchema,
  updateProductSchema,
  productQuerySchema,
};
