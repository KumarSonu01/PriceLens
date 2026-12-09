const scrapeAmazonProduct = require("../scrapers/amazonScraper");
const scrapeFlipkartProduct = require("../scrapers/flipkartScraper");
const scrapeZeptoProduct = require("../scrapers/zeptoScraper");
const scrapeBlinkitProduct = require("../scrapers/blinkitScraper");
const { SCRAPER_SELECTORS } = require("../scrapers/selectorsConfig");
const { LISTING_SOURCES } = require("../constants/listingSources");

const SCRAPER_REGISTRY = new Map([
  [
    "amazon",
    {
      key: "amazon",
      source: LISTING_SOURCES.AMAZON,
      scraper: scrapeAmazonProduct,
      allowedHosts: SCRAPER_SELECTORS.amazon.allowedHosts,
    },
  ],
  [
    "flipkart",
    {
      key: "flipkart",
      source: LISTING_SOURCES.FLIPKART,
      scraper: scrapeFlipkartProduct,
      allowedHosts: SCRAPER_SELECTORS.flipkart.allowedHosts,
    },
  ],
  [
    "zepto",
    {
      key: "zepto",
      source: LISTING_SOURCES.ZEPTO,
      scraper: scrapeZeptoProduct,
      allowedHosts: SCRAPER_SELECTORS.zepto.allowedHosts,
    },
  ],
  [
    "blinkit",
    {
      key: "blinkit",
      source: LISTING_SOURCES.BLINKIT,
      scraper: scrapeBlinkitProduct,
      allowedHosts: SCRAPER_SELECTORS.blinkit.allowedHosts,
    },
  ],
]);

const normalizeSourceKey = (source = "") =>
  String(source || "").trim().toLowerCase();

const getScraperEntry = (source) => {
  const key = normalizeSourceKey(source);
  return SCRAPER_REGISTRY.get(key) || null;
};

const getScraper = (source) => {
  const entry = getScraperEntry(source);
  return entry ? entry.scraper : null;
};

const detectSourceFromUrl = (url) => {
  try {
    const hostname = new URL(url).hostname.toLowerCase();
    for (const entry of SCRAPER_REGISTRY.values()) {
      if (
        entry.allowedHosts.some(
          (host) => hostname === host || hostname.endsWith(`.${host}`)
        )
      ) {
        return entry.source;
      }
    }
  } catch {
    // Ignore invalid URL
  }
  return null;
};

const scrapeBySource = async (source, url, options = {}) => {
  const entry = getScraperEntry(source);
  if (!entry) {
    throw new Error(`Unsupported scraper source: ${source}`);
  }
  return entry.scraper(url, options);
};

const listSupportedSources = () =>
  [...SCRAPER_REGISTRY.values()].map(({ key, source, allowedHosts }) => ({
    key,
    source,
    allowedHosts,
  }));

module.exports = {
  SCRAPER_REGISTRY,
  getScraperEntry,
  getScraper,
  detectSourceFromUrl,
  scrapeBySource,
  listSupportedSources,
};
