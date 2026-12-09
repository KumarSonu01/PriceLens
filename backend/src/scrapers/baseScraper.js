const { SCRAPER_SELECTORS } = require("./selectorsConfig");
const {
  BotChallengeError,
  RedirectError,
  HttpStatusError,
  ParseError,
} = require("./scraperErrors");
const {
  getCachedResult,
  setCachedResult,
  waitForRateLimit,
  fetchHtmlWithSession,
} = require("./scraperClient");
const {
  detectUnexpectedRedirect,
  detectChallenge,
  extractProductData,
  logAndSaveDebug,
} = require("./htmlExtractor");
const { mapAmazonProduct } = require("./amazonProductExtractor");
const {
  isPlaywrightFallbackEnabled,
  fetchHtmlWithPlaywright,
} = require("./playwrightFallback");

const validateAndThrowIfBlockedOrRedirected = ({
  html,
  url,
  finalUrl,
  httpStatus,
  config,
  allowContinueInterstitial = false,
}) => {
  const redirectCheck = detectUnexpectedRedirect({
    requestUrl: url,
    finalUrl,
    httpStatus,
    config,
  });
  if (redirectCheck.redirected) {
    logAndSaveDebug({
      source: config.source,
      url,
      finalUrl,
      httpStatus,
      html,
      reason: redirectCheck.reason,
    });
    throw new RedirectError(
      `${config.source} redirected to an unexpected page: ${redirectCheck.reason} (${finalUrl})`,
      {
        source: config.source,
        url,
        finalUrl,
        httpStatus,
      }
    );
  }

  const challengeCheck = detectChallenge({
    html,
    finalUrl,
    httpStatus,
    config,
  });
  if (challengeCheck.detected) {
    if (allowContinueInterstitial && challengeCheck.isContinueInterstitial) {
      return { retryWithPlaywright: true };
    }
    logAndSaveDebug({
      source: config.source,
      url,
      finalUrl,
      httpStatus,
      html,
      reason: challengeCheck.reason,
    });
    throw new BotChallengeError(
      `${config.source} blocked the request with a bot challenge: ${challengeCheck.reason}`,
      {
        source: config.source,
        url,
        finalUrl,
        httpStatus,
      }
    );
  }

  if (httpStatus >= 400) {
    logAndSaveDebug({
      source: config.source,
      url,
      finalUrl,
      httpStatus,
      html,
      reason: `HTTP error status ${httpStatus}`,
    });
    throw new HttpStatusError(
      `${config.source} returned HTTP ${httpStatus} for ${finalUrl}`,
      {
        source: config.source,
        url,
        finalUrl,
        httpStatus,
      }
    );
  }

  return { retryWithPlaywright: false };
};

const getAmazonExtractionFailure = (productData) => {
  if (!productData?.title) {
    return "Amazon product title could not be detected.";
  }
  if (!productData.asin) {
    return "Amazon product ASIN could not be detected.";
  }
  if (
    !productData.extractionSuccess ||
    !Number.isFinite(productData.price) ||
    productData.price <= 0
  ) {
    return "Amazon selling price could not be reliably identified.";
  }
  return "";
};

const createScraper = (siteKey) => {
  const config = SCRAPER_SELECTORS[siteKey];
  if (!config) {
    throw new Error(`Unknown scraper site key: ${siteKey}`);
  }

  const parseHtml = (html, { url = "", finalUrl = "", httpStatus = 200 } = {}) => {
    validateAndThrowIfBlockedOrRedirected({
      html,
      url,
      finalUrl: finalUrl || url,
      httpStatus,
      config,
    });

    const productData = extractProductData(html, siteKey, config, {
      pageUrl: finalUrl || url,
    });
    const amazonFailure =
      siteKey === "amazon" ? getAmazonExtractionFailure(productData) : "";
    if (amazonFailure) {
      logAndSaveDebug({
        source: config.source,
        url,
        finalUrl: finalUrl || url,
        httpStatus,
        html,
        reason: amazonFailure,
      });
      throw new ParseError(amazonFailure, {
        source: config.source,
        url,
        finalUrl: finalUrl || url,
        httpStatus,
      });
    }

    if (!productData.title) {
      logAndSaveDebug({
        source: config.source,
        url,
        finalUrl: finalUrl || url,
        httpStatus,
        html,
        reason: "Product title could not be detected from JSON-LD, Open Graph, or CSS selectors",
      });
      throw new ParseError(
        `${config.source} product title could not be detected at ${finalUrl || url} (HTTP ${httpStatus}).`,
        {
          source: config.source,
          url,
          finalUrl: finalUrl || url,
          httpStatus,
        }
      );
    }

    return {
      ...productData,
      source: config.source,
      productUrl: url,
    };
  };

  const scrape = async (url, options = {}) => {
    if (!url || typeof url !== "string") {
      throw new ParseError(`${config.source} scraper requires a valid URL`, {
        source: config.source,
        url: String(url || ""),
      });
    }

    if (!options.bypassCache) {
      const cached = getCachedResult(siteKey, url);
      if (cached) {
        return cached;
      }
    }

    const playwrightEnabled = isPlaywrightFallbackEnabled(options);

    await waitForRateLimit(siteKey);

    const fetchFn =
      options.fetchHtml ||
      ((targetUrl) =>
        fetchHtmlWithSession(targetUrl, siteKey, config, options));

    let { httpStatus, finalUrl, html } = await fetchFn(url);

    const check = validateAndThrowIfBlockedOrRedirected({
      html,
      url,
      finalUrl,
      httpStatus,
      config,
      allowContinueInterstitial: playwrightEnabled,
    });

    let productData = check.retryWithPlaywright
      ? null
      : extractProductData(html, siteKey, config, {
          pageUrl: finalUrl || url,
        });

    const needsPlaywrightFallback =
      !productData ||
      !productData.title ||
      (siteKey === "amazon" && getAmazonExtractionFailure(productData));
    if (needsPlaywrightFallback && playwrightEnabled) {
      const pwFn =
        options.fetchWithPlaywright ||
        ((targetUrl) =>
          fetchHtmlWithPlaywright(targetUrl, siteKey, config, options));

      const pwResult = await pwFn(url);
      httpStatus = pwResult.httpStatus;
      finalUrl = pwResult.finalUrl;
      html = pwResult.html;

      validateAndThrowIfBlockedOrRedirected({
        html,
        url,
        finalUrl,
        httpStatus,
        config,
        allowContinueInterstitial: false,
      });

      productData = extractProductData(html, siteKey, config, {
        pageUrl: finalUrl || url,
      });
      if (siteKey === "amazon" && pwResult.productData) {
        productData = mapAmazonProduct(
          pwResult.productData,
          productData || {},
          config.defaultCategory || "General"
        );
      }
    }

    const amazonFailure =
      siteKey === "amazon" ? getAmazonExtractionFailure(productData) : "";
    if (amazonFailure) {
      logAndSaveDebug({
        source: config.source,
        url,
        finalUrl,
        httpStatus,
        html,
        reason: amazonFailure,
      });
      throw new ParseError(amazonFailure, {
        source: config.source,
        url,
        finalUrl,
        httpStatus,
      });
    }

    if (!productData || !productData.title) {
      logAndSaveDebug({
        source: config.source,
        url,
        finalUrl,
        httpStatus,
        html,
        reason: "Product title could not be detected from JSON-LD, Open Graph, or CSS selectors",
      });
      throw new ParseError(
        `${config.source} product title could not be detected at ${finalUrl || url} (HTTP ${httpStatus}).`,
        {
          source: config.source,
          url,
          finalUrl,
          httpStatus,
        }
      );
    }

    if (!productData.price || productData.price <= 0) {
      console.warn(
        `Warning: ${config.source} product price could not be detected.`
      );
    }

    const result = {
      ...productData,
      source: config.source,
      productUrl: url,
    };

    if (!options.bypassCache) {
      setCachedResult(siteKey, url, result);
    }

    return result;
  };

  scrape.parseHtml = parseHtml;
  scrape.siteKey = siteKey;
  scrape.source = config.source;

  return scrape;
};

module.exports = {
  createScraper,
};
