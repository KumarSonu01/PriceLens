const { createScraper } = require("./baseScraper");

const scrapeFlipkartProduct = createScraper("flipkart");

module.exports = scrapeFlipkartProduct;
