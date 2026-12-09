const { describe, it, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const scrapeAmazonProduct = require("../src/scrapers/amazonScraper");
const scrapeFlipkartProduct = require("../src/scrapers/flipkartScraper");
const scrapeZeptoProduct = require("../src/scrapers/zeptoScraper");
const scrapeBlinkitProduct = require("../src/scrapers/blinkitScraper");
const {
  getScraper,
  detectSourceFromUrl,
  scrapeBySource,
  listSupportedSources,
} = require("../src/services/scraperService");
const {
  BotChallengeError,
  RedirectError,
  ParseError,
} = require("../src/scrapers/scraperErrors");
const {
  clearCache,
  clearCookies,
  resetRateLimits,
} = require("../src/scrapers/scraperClient");

const readFixture = (filename) =>
  fs.readFileSync(path.join(__dirname, "fixtures", filename), "utf8");

describe("Phase 2: All 4 site scrapers with saved HTML fixtures & registry", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env.NODE_ENV = "test";
    process.env.SCRAPER_PLAYWRIGHT_FALLBACK = "false";
    process.env.SCRAPER_CACHE_TTL_MS = "300000";
    process.env.SCRAPER_MIN_DELAY_MS = "0";
    process.env.SCRAPER_MAX_DELAY_MS = "0";
    clearCache();
    clearCookies();
    resetRateLimits();
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("parses saved Amazon HTML fixture", async () => {
    const html = readFixture("amazon.html");
    const url = "https://www.amazon.in/dp/B0CHWRXH8B";
    const result = await scrapeAmazonProduct(url, {
      fetchHtml: async () => ({ httpStatus: 200, finalUrl: url, html }),
    });

    assert.equal(
      result.title,
      "Apple AirPods Pro (2nd Generation) with MagSafe Case (USB-C)"
    );
    assert.equal(result.brand, "Apple");
    assert.equal(result.price, 19990);
    assert.equal(result.currency, "₹");
    assert.equal(result.formattedPrice, "₹19,990.00");
    assert.equal(result.asin, "B0CHWRXH8B");
    assert.equal(
      result.description,
      "Active Noise Cancellation and Personalized Spatial Audio."
    );
    assert.equal(result.rating, 4.5);
    assert.equal(result.reviewsCount, 12480);
    assert.equal(result.source, "Amazon");
    assert.equal(result.productUrl, url);
    assert.ok(result.images.length >= 2);
    assert.equal(result.specifications.Connectivity, "Bluetooth 5.3");
  });

  it("parses saved Flipkart HTML fixture", async () => {
    const html = readFixture("flipkart.html");
    const url = "https://www.flipkart.com/nothing-phone-2a-5g/p/itm12345";
    const result = await scrapeFlipkartProduct(url, {
      fetchHtml: async () => ({ httpStatus: 200, finalUrl: url, html }),
    });

    assert.equal(result.title, "Nothing Phone (2a) 5G (Black, 128 GB)");
    assert.equal(result.brand, "Nothing");
    assert.equal(result.price, 23999);
    assert.equal(result.rating, 4.4);
    assert.equal(result.reviewsCount, 8912);
    assert.equal(result.source, "Flipkart");
    assert.equal(result.productUrl, url);
    assert.equal(result.specifications.RAM, "8 GB RAM");
    assert.equal(result.specifications.Storage, "128 GB ROM");
  });

  it("parses saved Zepto HTML fixture (JSON-LD + CSS highlights)", async () => {
    const html = readFixture("zepto.html");
    const url = "https://www.zeptonow.com/pn/sony-wh-ch720n/pvid/abc123";
    const result = await scrapeZeptoProduct(url, {
      fetchHtml: async () => ({ httpStatus: 200, finalUrl: url, html }),
    });

    assert.equal(
      result.title,
      "Sony WH-CH720N Wireless Noise Cancelling Headphones"
    );
    assert.equal(result.brand, "Sony");
    assert.equal(result.category, "Headphones");
    assert.equal(result.price, 8990);
    assert.equal(result.rating, 4.6);
    assert.equal(result.reviewsCount, 412);
    assert.equal(result.source, "Zepto");
    assert.equal(result.productUrl, url);
    assert.ok(result.features.some((f) => f.includes("Processor V1")));
  });

  it("parses saved Blinkit HTML fixture (CSS fallback + attributes)", async () => {
    const html = readFixture("blinkit.html");
    const url = "https://blinkit.com/prn/boat-stone-352/prid/98765";
    const result = await scrapeBlinkitProduct(url, {
      fetchHtml: async () => ({ httpStatus: 200, finalUrl: url, html }),
    });

    assert.equal(result.title, "boAt Stone 352 Bluetooth Speaker (Black)");
    assert.equal(result.brand, "boAt");
    assert.equal(result.price, 1399);
    assert.equal(result.source, "Blinkit");
    assert.equal(result.productUrl, url);
    assert.ok(
      result.images.includes(
        "https://cdn.grofers.com/cdn-cgi/image/f=auto/app/images/products/boat-stone-352.jpg"
      )
    );
    assert.equal(result.specifications.Battery, "2200 mAh");
    assert.ok(result.features.some((f) => f.includes("10W RMS Stereo Sound")));
  });

  it("enforces same error types & caching on Zepto and Blinkit", async () => {
    let calls = 0;
    const html = readFixture("zepto.html");
    const zeptoUrl = "https://www.zeptonow.com/pn/sony-wh-ch720n/pvid/cache-test";

    await scrapeZeptoProduct(zeptoUrl, {
      fetchHtml: async (u) => {
        calls += 1;
        return { httpStatus: 200, finalUrl: u, html };
      },
    });
    await scrapeZeptoProduct(zeptoUrl, {
      fetchHtml: async (u) => {
        calls += 1;
        return { httpStatus: 200, finalUrl: u, html };
      },
    });
    assert.equal(calls, 1);

    await assert.rejects(
      () =>
        scrapeBlinkitProduct("https://blinkit.com/prn/test/prid/1", {
          fetchHtml: async (u) => ({
            httpStatus: 429,
            finalUrl: u,
            html: "<html><body>Too many requests - verify you are human</body></html>",
          }),
        }),
      (err) => err instanceof BotChallengeError
    );

    await assert.rejects(
      () =>
        scrapeZeptoProduct("https://www.zeptonow.com/pn/test/pvid/2", {
          fetchHtml: async () => ({
            httpStatus: 200,
            finalUrl: "https://www.zeptonow.com/login",
            html: "<html><body>Login</body></html>",
          }),
        }),
      (err) => err instanceof RedirectError
    );

    await assert.rejects(
      () =>
        scrapeBlinkitProduct("https://blinkit.com/prn/empty/prid/3", {
          fetchHtml: async (u) => ({
            httpStatus: 200,
            finalUrl: u,
            html: "<html><body><div>Empty</div></body></html>",
          }),
        }),
      (err) => err instanceof ParseError
    );
  });

  it("registers all four scrapers in scraperService registry", async () => {
    const supported = listSupportedSources().map((s) => s.source);
    assert.deepEqual(supported.sort(), ["Amazon", "Blinkit", "Flipkart", "Zepto"]);

    assert.equal(getScraper("Amazon"), scrapeAmazonProduct);
    assert.equal(getScraper("Flipkart"), scrapeFlipkartProduct);
    assert.equal(getScraper("Zepto"), scrapeZeptoProduct);
    assert.equal(getScraper("Blinkit"), scrapeBlinkitProduct);

    assert.equal(
      detectSourceFromUrl("https://www.zeptonow.com/pn/item/pvid/1"),
      "Zepto"
    );
    assert.equal(
      detectSourceFromUrl("https://blinkit.com/prn/item/prid/2"),
      "Blinkit"
    );

    const html = readFixture("blinkit.html");
    const viaRegistry = await scrapeBySource(
      "Blinkit",
      "https://blinkit.com/prn/boat-stone-352/prid/98765",
      {
        fetchHtml: async (u) => ({ httpStatus: 200, finalUrl: u, html }),
      }
    );
    assert.equal(viaRegistry.source, "Blinkit");
    assert.equal(viaRegistry.price, 1399);
  });
});
