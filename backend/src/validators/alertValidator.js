const Joi = require("joi");
const { objectId } = require("./commonValidator");

const createAlertSchema = Joi.object({
  productId: objectId.required(),
  targetPrice: Joi.number().positive().max(100000000).required(),
});

module.exports = {
  createAlertSchema,
};
