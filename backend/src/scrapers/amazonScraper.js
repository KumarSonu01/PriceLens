const { createScraper } = require("./baseScraper");

const scrapeAmazonProduct = createScraper("amazon");

module.exports = scrapeAmazonProduct;
