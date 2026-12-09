const Joi = require("joi");
const { objectId } = require("./commonValidator");

const addWishlistSchema = Joi.object({
  productId: objectId.required(),
});

module.exports = {
  addWishlistSchema,
};
