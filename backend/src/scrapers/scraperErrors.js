class ScraperError extends Error {
  constructor(message, { code = "SCRAPER_ERROR", statusCode = 500, source = "", url = "", finalUrl = "", httpStatus = null } = {}) {
    super(message);
    this.name = this.constructor.name;
    this.code = code;
    this.statusCode = statusCode;
    this.source = source;
    this.url = url;
    this.finalUrl = finalUrl;
    this.httpStatus = httpStatus;
    Error.captureStackTrace?.(this, this.constructor);
  }
}

class BotChallengeError extends ScraperError {
  constructor(message, meta = {}) {
    super(message, {
      code: "BOT_CHALLENGE",
      statusCode: 429,
      ...meta,
    });
  }
}

class RedirectError extends ScraperError {
  constructor(message, meta = {}) {
    super(message, {
      code: "REDIRECT_ERROR",
      statusCode: 502,
      ...meta,
    });
  }
}

class HttpStatusError extends ScraperError {
  constructor(message, meta = {}) {
    super(message, {
      code: "HTTP_STATUS_ERROR",
      statusCode: 502,
      ...meta,
    });
  }
}

class ParseError extends ScraperError {
  constructor(message, meta = {}) {
    super(message, {
      code: "PARSE_ERROR",
      statusCode: 422,
      ...meta,
    });
  }
}

module.exports = {
  ScraperError,
  BotChallengeError,
  RedirectError,
  HttpStatusError,
  ParseError,
};
