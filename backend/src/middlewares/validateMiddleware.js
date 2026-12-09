const Joi = require("joi");

const validate = (schemaOrMap) => {
  const isSingleJoiSchema = Joi.isSchema(schemaOrMap);

  return (req, res, next) => {
    if (isSingleJoiSchema) {
      const { error, value } = schemaOrMap.validate(req.body, {
        abortEarly: true,
        stripUnknown: false,
      });
      if (error) {
        return res.status(400).json({
          message: error.details[0].message,
        });
      }
      req.body = value;
      return next();
    }

    const targets = ["params", "query", "body"];
    for (const target of targets) {
      const schema = schemaOrMap?.[target];
      if (!schema) continue;
      const { error, value } = schema.validate(req[target], {
        abortEarly: true,
        stripUnknown: false,
      });
      if (error) {
        return res.status(400).json({
          message: error.details[0].message,
        });
      }
      if (target === "body") {
        req.body = value;
      } else if (target === "params") {
        Object.assign(req.params, value);
      } else if (target === "query" && req.query && typeof req.query === "object") {
        for (const k of Object.keys(value)) {
          req.query[k] = value[k];
        }
      }
    }

    return next();
  };
};

module.exports = validate;
