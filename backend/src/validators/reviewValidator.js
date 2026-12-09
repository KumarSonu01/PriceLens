const Joi = require("joi");
const { objectId } = require("./commonValidator");

const createReviewSchema = Joi.object({
  productId: objectId.required(),
  rating: Joi.number().integer().min(1).max(5).required(),
  comment: Joi.string().trim().min(1).max(2000).required(),
});

module.exports = {
  createReviewSchema,
};
