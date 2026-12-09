const { describe, it, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const scrapeAmazonProduct = require("../src/scrapers/amazonScraper");
const scrapeFlipkartProduct = require("../src/scrapers/flipkartScraper");
const {
  BotChallengeError,
  RedirectError,
  ParseError,
} = require("../src/scrapers/scraperErrors");
const {
  clearCache,
  clearCookies,
  resetRateLimits,
  getCookieHeader,
  buildBrowserHeaders,
  fetchHtmlWithSession,
  getCacheSize,
} = require("../src/scrapers/scraperClient");
const { SCRAPER_SELECTORS } = require("../src/scrapers/selectorsConfig");

const DEBUG_DIR = path.resolve(__dirname, "../debug");

describe("Phase 1: Amazon & Flipkart scrapers", () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalPwFlag = process.env.SCRAPER_PLAYWRIGHT_FALLBACK;
  const originalCacheTtl = process.env.SCRAPER_CACHE_TTL_MS;
  const originalMinDelay = process.env.SCRAPER_MIN_DELAY_MS;
  const originalMaxDelay = process.env.SCRAPER_MAX_DELAY_MS;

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
    process.env.NODE_ENV = originalNodeEnv;
    process.env.SCRAPER_PLAYWRIGHT_FALLBACK = originalPwFlag;
    process.env.SCRAPER_CACHE_TTL_MS = originalCacheTtl;
    process.env.SCRAPER_MIN_DELAY_MS = originalMinDelay;
    process.env.SCRAPER_MAX_DELAY_MS = originalMaxDelay;
  });

  it("uses the verified Amazon selling-price element instead of metadata or other prices", () => {
    const htmlWithAll = `
      <html>
        <head>
          <meta property="og:title" content="OG Title Should Not Win" />
          <meta property="og:price:amount" content="1999" />
          <script type="application/ld+json">
            {
              "@context": "https://schema.org",
              "@type": "Product",
              "name": "JSON-LD Phone Pro",
              "brand": { "@type": "Brand", "name": "TestBrand" },
              "description": "From JSON-LD",
              "image": ["https://example.com/jsonld.jpg"],
              "offers": { "@type": "Offer", "price": "49999" },
              "aggregateRating": { "ratingValue": "4.6", "reviewCount": "320" }
            }
          </script>
        </head>
        <body>
          <input id="ASIN" value="B0TEST1234" />
          <span id="productTitle">Samsung Galaxy Test</span>
          <div id="corePriceDisplay_desktop_feature_div">
            <span class="a-price"><span class="a-offscreen">₹999</span></span>
            <span class="priceToPay a-price">
              <span class="a-price-symbol">₹</span>
              <span class="a-price-whole">49,999</span>
              <span class="a-price-fraction">50</span>
            </span>
          </div>
        </body>
      </html>
    `;

    const res = scrapeAmazonProduct.parseHtml(htmlWithAll, {
      url: "https://www.amazon.in/dp/B0TEST123",
    });
    assert.equal(res.title, "Samsung Galaxy Test");
    assert.equal(res.price, 49999.5);
    assert.equal(res.currency, "₹");
    assert.equal(res.formattedPrice, "₹49,999.50");
    assert.equal(
      res.priceSource,
      "#corePriceDisplay_desktop_feature_div"
    );
    assert.equal(res.asin, "B0TEST1234");
    assert.equal(res.source, "Amazon");
    assert.equal(res.extractionSuccess, true);
  });

  it("falls back to Open Graph meta tags when JSON-LD is absent", () => {
    const htmlWithOg = `
      <html>
        <head>
          <meta property="og:title" content="OG Galaxy Watch" />
          <meta property="og:price:amount" content="12499.50" />
          <meta property="og:description" content="Smartwatch OG desc" />
          <meta property="og:image" content="https://example.com/og-watch.jpg" />
          <meta property="product:brand" content="GalaxyBrand" />
        </head>
        <body>
          <span class="VU-ZEz">CSS Fallback Title</span>
        </body>
      </html>
    `;

    const res = scrapeFlipkartProduct.parseHtml(htmlWithOg, {
      url: "https://www.flipkart.com/galaxy-watch/p/itm123",
    });
    assert.equal(res.title, "OG Galaxy Watch");
    assert.equal(res.price, 12499.5);
    assert.equal(res.brand, "GalaxyBrand");
    assert.equal(res.description, "Smartwatch OG desc");
    assert.equal(res.source, "Flipkart");
    assert.ok(res.images.includes("https://example.com/og-watch.jpg"));
  });

  it("falls back to CSS selectors from selectorsConfig when JSON-LD and OG are absent", () => {
    const amazonCssHtml = `
      <html>
        <body>
          <input id="ASIN" value="B0TESTCSS1" />
          <span id="productTitle">Amazon CSS Headphones</span>
          <a id="bylineInfo">Visit the SoundMax Store</a>
          <div id="corePrice_feature_div">
            <span class="priceToPay a-price">
              <span class="a-price-symbol">₹</span>
              <span class="a-price-whole">2,999</span>
            </span>
          </div>
          <img id="landingImage" src="https://m.media-amazon.com/images/I/test._SX300_.jpg" />
          <span id="acrPopover">4.3 out of 5 stars</span>
          <span id="acrCustomerReviewText">1,245 ratings</span>
          <div id="feature-bullets"><ul><li><span>Active noise cancellation for travel</span></li></ul></div>
        </body>
      </html>
    `;

    const amazonRes = scrapeAmazonProduct.parseHtml(amazonCssHtml, {
      url: "https://www.amazon.in/dp/B0TESTCSS",
    });
    assert.equal(amazonRes.title, "Amazon CSS Headphones");
    assert.equal(amazonRes.price, 2999);
    assert.equal(amazonRes.brand, "SoundMax");
    assert.equal(amazonRes.rating, 4.3);
    assert.equal(amazonRes.reviewsCount, 1245);
    assert.ok(amazonRes.images.includes("https://m.media-amazon.com/images/I/test.jpg"));

    const flipkartCssHtml = `
      <html>
        <body>
          <span class="VU-ZEz">Flipkart CSS Phone 5G</span>
          <span class="G6XhRU">PhoneCo</span>
          <div class="Nx9bqj CxhGGd">₹18,499</div>
          <div class="XQDdHH">4.4</div>
          <span class="Wphh3N">4,510 Ratings & 300 Reviews</span>
          <img class="DByuf4" src="https://rukminim2.flixcart.com/image/phone.jpg" />
        </body>
      </html>
    `;

    const flipkartRes = scrapeFlipkartProduct.parseHtml(flipkartCssHtml, {
      url: "https://www.flipkart.com/phone-5g/p/itm456",
    });
    assert.equal(flipkartRes.title, "Flipkart CSS Phone 5G");
    assert.equal(flipkartRes.price, 18499);
    assert.equal(flipkartRes.brand, "PhoneCo");
    assert.equal(flipkartRes.rating, 4.4);
    assert.equal(flipkartRes.reviewsCount, 4510);
  });

  it("handles Amazon whole prices, alternate price containers, missing optional data, and out-of-stock status", () => {
    const cases = [
      {
        container: "apex_desktop",
        price: "1,23,456",
        expected: 123456,
        fraction: "",
      },
      {
        container: "corePrice_feature_div",
        price: "1,234",
        expected: 1234.5,
        fraction: "5",
        availability: "Currently unavailable.",
      },
    ];

    for (const testCase of cases) {
      const html = `
        <div id="dp" data-asin="B0TESTASIN"></div>
        <span id="productTitle">Amazon test product</span>
        <div id="${testCase.container}">
          <span class="priceToPay a-price">
            <span class="a-price-symbol">₹</span>
            <span class="a-price-whole">${testCase.price}</span>
            ${testCase.fraction ? `<span class="a-price-fraction">${testCase.fraction}</span>` : ""}
          </span>
        </div>
        ${testCase.availability ? `<div id="availability">${testCase.availability}</div>` : ""}
      `;
      const result = scrapeAmazonProduct.parseHtml(html, {
        url: "https://www.amazon.in/dp/B0TESTASIN",
      });

      assert.equal(result.price, testCase.expected);
      assert.equal(result.availability, testCase.availability || null);
      assert.equal(result.inStock, testCase.availability ? false : null);
      assert.deepEqual(result.images, []);
      assert.equal(result.description, "");
    }
  });

  it("rejects Amazon prices outside the verified selling-price containers", () => {
    const html = `
      <meta property="og:price:amount" content="12345" />
      <script type="application/ld+json">
        {"@type":"Product","offers":{"@type":"Offer","price":"54321"}}
      </script>
      <input id="ASIN" value="B0TESTASIN" />
      <span id="productTitle">Amazon test product</span>
      <div id="corePriceDisplay_desktop_feature_div">
        <span class="a-price"><span class="a-price-whole">99,999</span></span>
      </div>
      <span class="priceToPay a-price">
        <span class="a-price-symbol">₹</span>
        <span class="a-price-whole">1</span>
      </span>
    `;

    assert.throws(
      () =>
        scrapeAmazonProduct.parseHtml(html, {
          url: "https://www.amazon.in/dp/B0TESTASIN",
        }),
      (error) =>
        error instanceof ParseError &&
        /selling price could not be reliably identified/i.test(error.message)
    );
  });

  it("extracts visible Amazon product data without treating embedded A+ styles as description", () => {
    const html = `
      <input id="ASIN" value="B0TESTASIN" />
      <span id="productTitle">Amazon product with optional fields</span>
      <div id="apex_desktop">
        <span class="priceToPay a-price">
          <span class="a-price-symbol">₹</span>
          <span class="a-price-whole">2,500</span>
          <span class="a-price-fraction">00</span>
        </span>
      </div>
      <div id="aplus_feature_div">
        <style>.hidden { display: none; }</style>
        <p>Visible product description.</p>
      </div>
      <div id="feature-bullets">
        <ul><li><span>Long battery life for daily use</span></li></ul>
      </div>
    `;
    const result = scrapeAmazonProduct.parseHtml(html, {
      url: "https://www.amazon.in/dp/B0TESTASIN",
    });

    assert.equal(result.description, "Visible product description.");
    assert.deepEqual(result.features, ["Long battery life for daily use"]);
    assert.deepEqual(result.images, []);
  });

  it("throws typed BotChallengeError for CAPTCHA and Robot Check pages", () => {
    const captchaHtml = `
      <html>
        <head><title>Robot Check</title></head>
        <body>
          <h4>Enter the characters you see below</h4>
          <form action="/errors/validateCaptcha"><input id="captchacharacters" /></form>
        </body>
      </html>
    `;

    assert.throws(
      () =>
        scrapeAmazonProduct.parseHtml(captchaHtml, {
          url: "https://www.amazon.in/dp/B0TEST",
          httpStatus: 200,
        }),
      (err) => err instanceof BotChallengeError && err.code === "BOT_CHALLENGE"
    );
  });

  it("throws typed RedirectError for login/homepage/unapproved redirects", () => {
    assert.throws(
      () =>
        scrapeAmazonProduct.parseHtml("<html><body>Sign in</body></html>", {
          url: "https://www.amazon.in/dp/B0TEST",
          finalUrl: "https://www.amazon.in/ap/signin?openid.pape.max_auth_age=0",
          httpStatus: 200,
        }),
      (err) => err instanceof RedirectError && err.code === "REDIRECT_ERROR"
    );

    assert.throws(
      () =>
        scrapeFlipkartProduct.parseHtml("<html><body>Home</body></html>", {
          url: "https://www.flipkart.com/some-item/p/itm123",
          finalUrl: "https://www.flipkart.com/",
          httpStatus: 200,
        }),
      (err) => err instanceof RedirectError && err.code === "REDIRECT_ERROR"
    );
  });

  it("logs failure diagnostics and saves debug HTML only in development mode", () => {
    const logged = [];
    const origError = console.error;
    console.error = (...args) => logged.push(args.join(" "));

    const beforeFiles = fs.existsSync(DEBUG_DIR) ? fs.readdirSync(DEBUG_DIR) : [];
    try {
      // Non-dev mode: should NOT write debug HTML
      assert.throws(
        () =>
          scrapeFlipkartProduct.parseHtml("<html><body><div>Empty shell</div></body></html>", {
            url: "https://www.flipkart.com/empty/p/itm1",
              finalUrl: "https://www.flipkart.com/empty/p/itm1?access_token=secret-value",
            httpStatus: 200,
          }),
        (err) => err instanceof ParseError && err.code === "PARSE_ERROR"
      );

      const afterTestFiles = fs.existsSync(DEBUG_DIR) ? fs.readdirSync(DEBUG_DIR) : [];
      assert.equal(afterTestFiles.length, beforeFiles.length);

      const combinedLogs = logged.join("\n");
      assert.match(combinedLogs, /HTTP Status: 200/);
      assert.match(combinedLogs, /Final URL: https:\/\/www\.flipkart\.com\/empty\/p\/itm1/);
      assert.match(combinedLogs, /Body sample:/);
      assert.doesNotMatch(combinedLogs, /secret-value/);

      // Development mode: SHOULD write debug HTML
      process.env.NODE_ENV = "development";
      assert.throws(
        () =>
          scrapeAmazonProduct.parseHtml("<html><body><div>Unparseable Amazon</div></body></html>", {
            url: "https://www.amazon.in/dp/B0EMPTY",
            finalUrl: "https://www.amazon.in/dp/B0EMPTY",
            httpStatus: 200,
          }),
        (err) => err instanceof ParseError
      );

      const afterDevFiles = fs.existsSync(DEBUG_DIR) ? fs.readdirSync(DEBUG_DIR) : [];
      const created = afterDevFiles.filter((f) => !beforeFiles.includes(f));
      assert.equal(created.length, 1);

      // Clean up created debug file
      for (const f of created) {
        fs.unlinkSync(path.join(DEBUG_DIR, f));
      }
    } finally {
      console.error = origError;
    }
  });

  it("sends realistic headers, reuses session cookies, caches with TTL, and delays requests", async () => {
    const headers = buildBrowserHeaders("amazon");
    assert.ok(headers["User-Agent"].includes("Mozilla/5.0"));
    assert.ok(headers.Accept.includes("text/html"));
    assert.ok(headers["Accept-Language"].includes("en-IN"));

    // Session cookie reuse across requests
    let calls = 0;
    const seenCookieHeaders = [];
    const mockFetch = async (url, init) => {
      calls += 1;
      seenCookieHeaders.push(init.headers.Cookie || "");
      return {
        status: 200,
        url,
        headers: {
          getSetCookie: () => ["session-id=abc123; Path=/; HttpOnly"],
        },
        text: async () =>
          '<html><body><input id="ASIN" value="B0CACH0001" /><span id="productTitle">Cached Item</span><div id="corePriceDisplay_desktop_feature_div"><span class="priceToPay a-price"><span class="a-price-symbol">₹</span><span class="a-price-whole">500</span></span></div></body></html>',
      };
    };

    const url = "https://www.amazon.in/dp/B0CACH0001";
    const first = await scrapeAmazonProduct(url, { fetchHtml: (u) => fetchHtmlWithSession(u, "amazon", SCRAPER_SELECTORS.amazon, { fetchImpl: mockFetch }) });
    assert.equal(first.title, "Cached Item");
    assert.equal(getCacheSize(), 1);
    assert.equal(getCookieHeader("amazon"), "session-id=abc123");

    // Second call uses TTL cache (does not invoke fetch)
    const second = await scrapeAmazonProduct(url, { fetchHtml: (u) => fetchHtmlWithSession(u, "amazon", SCRAPER_SELECTORS.amazon, { fetchImpl: mockFetch }) });
    assert.equal(second.title, "Cached Item");
    assert.equal(calls, 1);

    // Bypass cache sends stored session Cookie header
    await scrapeAmazonProduct(url, {
      bypassCache: true,
      fetchHtml: (u) =>
        fetchHtmlWithSession(u, "amazon", SCRAPER_SELECTORS.amazon, {
          fetchImpl: mockFetch,
        }),
    });
    assert.equal(calls, 2);
    assert.equal(seenCookieHeaders[1], "session-id=abc123");
  });

  it("uses Playwright fallback only when feature flag is enabled", async () => {
    const jsShellHtml = "<html><body><div id='root'></div><script>/* hydration */</script></body></html>";
    const renderedHtml = `
      <html><body>
        <input id="ASIN" value="B0JS000002" />
        <span id="productTitle">JS Rendered Product</span>
        <div id="corePriceDisplay_desktop_feature_div">
          <span class="priceToPay a-price">
            <span class="a-price-symbol">₹</span>
            <span class="a-price-whole">4,599</span>
          </span>
        </div>
      </body></html>
    `;

    let pwCalls = 0;
    const mockFetchHtml = async (url) => ({
      httpStatus: 200,
      finalUrl: url,
      html: jsShellHtml,
    });
    const mockPwFetch = async (url) => {
      pwCalls += 1;
      return {
        httpStatus: 200,
        finalUrl: url,
        html: renderedHtml,
      };
    };

    // Flag OFF -> throws ParseError without calling Playwright
    await assert.rejects(
      () =>
        scrapeAmazonProduct("https://www.amazon.in/dp/B0JS1", {
          fetchHtml: mockFetchHtml,
          fetchWithPlaywright: mockPwFetch,
        }),
      (err) => err instanceof ParseError
    );
    assert.equal(pwCalls, 0);

    // Flag ON -> falls back to Playwright and succeeds
    process.env.SCRAPER_PLAYWRIGHT_FALLBACK = "true";
    const result = await scrapeAmazonProduct("https://www.amazon.in/dp/B0JS2", {
      fetchHtml: mockFetchHtml,
      fetchWithPlaywright: mockPwFetch,
    });
    assert.equal(pwCalls, 1);
    assert.equal(result.title, "JS Rendered Product");
    assert.equal(result.price, 4599);
  });
});
