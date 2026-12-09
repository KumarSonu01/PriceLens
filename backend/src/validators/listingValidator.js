const Joi = require("joi");
const { objectId } = require("./commonValidator");

const VALID_SOURCES = [
  "amazon",
  "Amazon",
  "flipkart",
  "Flipkart",
  "blinkit",
  "Blinkit",
  "zepto",
  "Zepto",
  "local",
  "Local",
  "Local Seller",
];

const listingSchema = Joi.object({
  product: objectId.required(),
  source: Joi.string().valid(...VALID_SOURCES).required(),
  price: Joi.number().positive().max(100000000).required(),
  stock: Joi.boolean(),
  deliveryInfo: Joi.string().trim().max(200).allow(""),
  offer: Joi.string().trim().max(300).allow(""),
  productUrl: Joi.string().uri({ scheme: ["http", "https"] }).max(2048).allow(""),
  rating: Joi.number().min(0).max(5),
  reviewsCount: Joi.number().integer().min(0),
  images: Joi.array().items(Joi.string().uri({ scheme: ["http", "https"] }).max(2048)).max(20),
  offers: Joi.array().items(Joi.string().max(300)).max(20),
});

const updateListingSchema = Joi.object({
  price: Joi.number().positive().max(100000000),
  stock: Joi.boolean(),
  deliveryInfo: Joi.string().trim().max(200).allow(""),
  offer: Joi.string().trim().max(300).allow(""),
  productUrl: Joi.string().uri({ scheme: ["http", "https"] }).max(2048).allow(""),
}).min(1);

module.exports = {
  listingSchema,
  updateListingSchema,
};
