const Joi = require("joi");

const objectId = Joi.string()
  .trim()
  .pattern(/^[a-fA-F0-9]{24}$/)
  .messages({ "string.pattern.base": "Invalid resource ID format" });

const objectIdParam = (paramName = "id") =>
  Joi.object({
    [paramName]: objectId.required(),
  });

module.exports = {
  objectId,
  objectIdParam,
};
