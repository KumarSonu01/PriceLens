const Joi = require("joi");

const importUrlSchema = Joi.object({
  url: Joi.string()
    .trim()
    .uri({ scheme: ["http", "https"] })
    .max(2048)
    .required(),
});

module.exports = {
  importUrlSchema,
};
