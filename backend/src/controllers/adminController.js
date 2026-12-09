const asyncHandler = require("../middlewares/asyncHandler");
const Product = require("../models/Product");
const Listing = require("../models/Listing");
const PriceHistory = require("../models/PriceHistory");
const User = require("../models/User");
const PriceAlert = require("../models/PriceAlert");
const createSlug = require("../utils/slugify");
const findMatchingProduct = require("../utils/findMatchingProduct");
const normalizeProduct = require("../utils/normalizeProduct");
const { getScraper, scrapeBySource } = require("../services/scraperService");
const { LISTING_SOURCES } = require("../constants/listingSources");

const SCRAPE_TIMEOUT_MS = 15 * 1000;

const scrapeWithTimeout = (source, url, timeoutMs = SCRAPE_TIMEOUT_MS) => {
  const controller = new AbortController();
  let timeoutId;

  const timeoutPromise = new Promise((_, reject) => {
    timeoutId = setTimeout(() => {
      const error = new Error("Product scraping timed out");
      error.code = "SCRAPE_TIMEOUT";
      reject(error);
      controller.abort();
    }, timeoutMs);
  });

  return Promise.race([
    scrapeBySource(source, url, {
      timeoutMs,
      signal: controller.signal,
    }),
    timeoutPromise,
  ]).finally(() => clearTimeout(timeoutId));
};

const getAdminStats = asyncHandler(async (req, res) => {
  const totalProducts = await Product.countDocuments();
  const totalListings = await Listing.countDocuments();
  const totalUsers = await User.countDocuments();
  const totalSellers = await User.countDocuments({ role: "local_seller" });
  const importedProducts = await Listing.countDocuments({ isScraped: true });
  const totalAlerts = await PriceAlert.countDocuments();
  const activeAlerts = await PriceAlert.countDocuments({ isTriggered: false });
  const triggeredAlerts = await PriceAlert.countDocuments({ isTriggered: true });

  res.status(200).json({
    totalProducts,
    totalListings,
    totalUsers,
    totalSellers,
    importedProducts,
    totalAlerts,
    activeAlerts,
    triggeredAlerts,
  });
});

const importProductFromSource = async (
  source,
  req,
  res,
  timeoutMs = SCRAPE_TIMEOUT_MS
) => {
  const { url } = req.body;

  if (!url) {
    return res.status(400).json({
      success: false,
      code: "INVALID_PRODUCT_URL",
      message: "Product URL is required.",
    });
  }

  let scrapedData;
  try {
    scrapedData = await scrapeWithTimeout(source, url, timeoutMs);
  } catch (error) {
    const scrapeError = new Error(
      error instanceof Error ? error.message : String(error)
    );
    scrapeError.name = error?.name || "Error";
    if (error?.code === "SCRAPE_TIMEOUT") {
      scrapeError.code = "SCRAPE_TIMEOUT";
    } else if (error?.code === "BROWSER_UNAVAILABLE") {
      scrapeError.code = "BROWSER_UNAVAILABLE";
    } else if (
      error?.code === "BOT_CHALLENGE" ||
      error?.code === "SCRAPE_BLOCKED"
    ) {
      scrapeError.code = "SCRAPE_BLOCKED";
    } else {
      scrapeError.code = "SCRAPE_FAILED";
    }
    if (Number.isInteger(error?.httpStatus)) {
      scrapeError.httpStatus = error.httpStatus;
    }
    throw scrapeError;
  }

  if (!Number.isFinite(scrapedData?.price) || scrapedData.price <= 0) {
    const error = new Error("Scraper did not return a valid selling price.");
    error.code = "SCRAPE_FAILED";
    throw error;
  }

  const normalizedSpecs = normalizeProduct(scrapedData.specifications);
  const featuresText = (scrapedData.features || []).join(" ");

  const ramMatch = featuresText.match(/(\d+)\s*GB\s*RAM/i);
  const storageMatch = featuresText.match(/(\d+)\s*GB\s*ROM/i);

  if (ramMatch && !normalizedSpecs.RAM) {
    normalizedSpecs.RAM = `${ramMatch[1]} GB`;
  }

  if (storageMatch && !normalizedSpecs.Storage) {
    normalizedSpecs.Storage = `${storageMatch[1]} GB`;
  }

  const slug = createSlug(scrapedData.title);

  let product = await Product.findOne({ slug });

  if (!product) {
    product = await findMatchingProduct(scrapedData.title, scrapedData.brand);
  }

  if (!product) {
    product = await Product.create({
      title: scrapedData.title,
      slug,
      brand: scrapedData.brand,
      category: scrapedData.category,
      description: scrapedData.description,
      specifications: normalizedSpecs,
      features: scrapedData.features || [],
      images: scrapedData.images,
      overallRating: scrapedData.rating,
    });
  }

  let listing = await Listing.findOne({
    product: product._id,
    source: scrapedData.source || source,
  });

  if (!listing) {
    listing = await Listing.create({
      product: product._id,
      source: scrapedData.source || source,
      seller: null,
      price: scrapedData.price,
      stock: scrapedData.inStock === false ? false : true,
      productUrl: scrapedData.productUrl,
      rating: scrapedData.rating || 0,
      reviewsCount: scrapedData.reviewsCount || 0,
      images: scrapedData.images,
      offer: "NA",
      isScraped: true,
      scrapedAt: new Date(),
    });

    await PriceHistory.create({
      product: product._id,
      listing: listing._id,
      price: scrapedData.price,
    });
  }

  res.status(200).json({
    success: true,
    product,
    listing,
  });
};

const createImportHandler = (source, timeoutMs = SCRAPE_TIMEOUT_MS) =>
  async (req, res) => {
    const startedAt = Date.now();
    try {
      return await importProductFromSource(source, req, res, timeoutMs);
    } catch (error) {
      const failure =
        error instanceof Error
          ? error
          : new Error(String(error || "Unknown import error"));
      const code = [
        "SCRAPE_TIMEOUT",
        "SCRAPE_BLOCKED",
        "BROWSER_UNAVAILABLE",
        "SCRAPE_FAILED",
      ].includes(failure.code)
        ? failure.code
        : "IMPORT_FAILED";
      let status = 503;
      let message = "Product import failed. Please try again.";
      if (code === "SCRAPE_TIMEOUT") {
        status = 504;
        message = "Product scraping timed out. Please try again.";
      } else if (code === "SCRAPE_BLOCKED") {
        message = "The retailer blocked this request. Please try again later.";
      } else if (code === "BROWSER_UNAVAILABLE") {
        message = "The scraper browser is unavailable on the server.";
      } else if (code === "SCRAPE_FAILED") {
        status = 502;
        message = "Product scraping failed. Check the URL and try again.";
      }

      console.error("Admin product import failed", {
        site: source,
        code,
        errorName: failure.name,
        durationMs: Date.now() - startedAt,
        ...(Number.isInteger(failure.httpStatus)
          ? { upstreamStatus: failure.httpStatus }
          : {}),
      });

      return res.status(status).json({ success: false, code, message });
    }
  };

const importFlipkartProduct = createImportHandler(LISTING_SOURCES.FLIPKART);
const importAmazonProduct = createImportHandler(LISTING_SOURCES.AMAZON);
const importZeptoProduct = createImportHandler(LISTING_SOURCES.ZEPTO);
const importBlinkitProduct = createImportHandler(LISTING_SOURCES.BLINKIT);

const refreshProductPrice = asyncHandler(async (req, res) => {
  const product = await Product.findById(req.params.id);

  if (!product) {
    res.status(404);
    throw new Error("Product not found");
  }

  let listing = await Listing.findOne({
    product: product._id,
    source: LISTING_SOURCES.FLIPKART,
  });

  if (!listing) {
    listing = await Listing.findOne({
      product: product._id,
      isScraped: true,
    });
  }

  if (!listing) {
    res.status(404);
    throw new Error("Scraped listing not found");
  }

  const scraper = getScraper(listing.source);
  if (!scraper) {
    res.status(400);
    throw new Error(`Unsupported scraper source: ${listing.source}`);
  }

  const scrapedData = await scraper(listing.productUrl);
  if (!Number.isFinite(scrapedData?.price) || scrapedData.price <= 0) {
    return res.status(502).json({
      success: false,
      code: "SCRAPE_FAILED",
      message: "Scraper did not return a valid selling price.",
    });
  }

  const oldPrice = listing.price;

  listing.price = scrapedData.price;
  listing.rating = scrapedData.rating;
  listing.reviewsCount = scrapedData.reviewsCount;
  listing.images = scrapedData.images;
  if (typeof scrapedData.inStock === "boolean") {
    listing.stock = scrapedData.inStock;
  }
  listing.scrapedAt = new Date();

  await listing.save();

  if (oldPrice !== scrapedData.price) {
    await PriceHistory.create({
      product: product._id,
      listing: listing._id,
      price: scrapedData.price,
    });
  }

  res.status(200).json({
    success: true,
    oldPrice,
    newPrice: scrapedData.price,
    listing,
  });
});

module.exports = {
  getAdminStats,
  createImportHandler,
  scrapeWithTimeout,
  importFlipkartProduct,
  importAmazonProduct,
  importZeptoProduct,
  importBlinkitProduct,
  refreshProductPrice,
};
