const Joi = require("joi");

const OBJECT_ID_REGEX = /^[a-fA-F0-9]{24}$/;

const compareQuerySchema = Joi.object({
  ids: Joi.string()
    .trim()
    .required()
    .custom((value, helpers) => {
      const parts = value.split(",").map((s) => s.trim());
      if (parts.length < 2 || parts.length > 10) {
        return helpers.error("any.invalid");
      }
      if (parts.some((id) => !OBJECT_ID_REGEX.test(id))) {
        return helpers.error("any.invalid");
      }
      return parts.join(",");
    })
    .messages({
      "any.invalid": "Provide 2 to 10 comma-separated valid product IDs",
    }),
});

module.exports = {
  compareQuerySchema,
};
