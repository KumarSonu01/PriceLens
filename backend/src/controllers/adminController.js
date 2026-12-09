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

const importProductFromSource = async (source, req, res) => {
  const { url } = req.body;

  if (!url) {
    res.status(400);
    throw new Error("Product URL is required");
  }

  const scrapedData = await scrapeBySource(source, url);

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
      stock: true,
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

const importFlipkartProduct = asyncHandler(async (req, res) =>
  importProductFromSource(LISTING_SOURCES.FLIPKART, req, res)
);

const importAmazonProduct = asyncHandler(async (req, res) =>
  importProductFromSource(LISTING_SOURCES.AMAZON, req, res)
);

const importZeptoProduct = asyncHandler(async (req, res) =>
  importProductFromSource(LISTING_SOURCES.ZEPTO, req, res)
);

const importBlinkitProduct = asyncHandler(async (req, res) =>
  importProductFromSource(LISTING_SOURCES.BLINKIT, req, res)
);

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

  const oldPrice = listing.price;

  listing.price = scrapedData.price;
  listing.rating = scrapedData.rating;
  listing.reviewsCount = scrapedData.reviewsCount;
  listing.images = scrapedData.images;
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
  importFlipkartProduct,
  importAmazonProduct,
  importZeptoProduct,
  importBlinkitProduct,
  refreshProductPrice,
};
