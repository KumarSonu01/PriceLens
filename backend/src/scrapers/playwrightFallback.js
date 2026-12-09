const {
  getSessionCookieObjects,
  setSessionCookiesFromPlaywright,
  buildBrowserHeaders,
} = require("./scraperClient");
const { validateScraperUrl, isAllowedHostname } = require("../utils/ssrfGuard");
const { getAmazonProduct } = require("./amazonProductExtractor");

const isPlaywrightFallbackEnabled = (options = {}) => {
  if (typeof options.playwrightFallback === "boolean") {
    return options.playwrightFallback;
  }
  return process.env.SCRAPER_PLAYWRIGHT_FALLBACK === "true";
};

const fetchHtmlWithPlaywright = async (
  url,
  siteKey,
  siteConfig,
  { timeoutMs = 60000, signal } = {}
) => {
  await validateScraperUrl(url, siteConfig.allowedHosts, {
    source: siteConfig.source,
  });

  let chromium;
  try {
    ({ chromium } = require("playwright"));
  } catch (cause) {
    const error = new Error("Playwright browser is unavailable");
    error.code = "BROWSER_UNAVAILABLE";
    error.cause = cause;
    throw error;
  }

  let browser;
  try {
    browser = await chromium.launch({
      headless: true,
      timeout: timeoutMs,
      args: [
        "--no-sandbox",
        "--disable-setuid-sandbox",
        "--disable-dev-shm-usage",
      ],
    });
  } catch (cause) {
    const error = new Error("Playwright browser is unavailable");
    error.code = "BROWSER_UNAVAILABLE";
    error.cause = cause;
    throw error;
  }

  const closeBrowserOnAbort = () => {
    browser.close().catch(() => {});
  };
  signal?.addEventListener("abort", closeBrowserOnAbort, { once: true });

  try {
    if (signal?.aborted) {
      throw new Error("Product scraping aborted");
    }

    const headers = buildBrowserHeaders(siteKey);
    const context = await browser.newContext({
      viewport: { width: 1366, height: 768 },
      userAgent: headers["User-Agent"],
      locale: "en-IN",
      timezoneId: "Asia/Kolkata",
      extraHTTPHeaders: {
        "Accept-Language": headers["Accept-Language"],
        Accept: headers.Accept,
        "Upgrade-Insecure-Requests": "1",
      },
    });

    const parsedUrl = new URL(url);
    const seedCookies = getSessionCookieObjects(siteKey, parsedUrl.hostname);
    if (seedCookies.length > 0) {
      await context.addCookies(seedCookies).catch(() => {});
    }

    const page = await context.newPage();

    // Prevent navigation redirects to unapproved hosts or non-HTTP schemes
    await page.route("**/*", async (route) => {
      const req = route.request();
      if (req.isNavigationRequest()) {
        try {
          const reqUrl = new URL(req.url());
          if (
            (reqUrl.protocol !== "https:" && reqUrl.protocol !== "http:") ||
            !isAllowedHostname(reqUrl.hostname, siteConfig.allowedHosts)
          ) {
            return route.abort();
          }
        } catch {
          return route.abort();
        }
      }
      return route.continue();
    });

    const response = await page.goto(url, {
      waitUntil: "domcontentloaded",
      timeout: timeoutMs,
    });

    await page.waitForTimeout(3000);

    // Handle Amazon "Continue shopping" interstitial if encountered
    if (siteConfig?.interstitialContinueText) {
      const bodyText = await page
        .locator("body")
        .innerText()
        .catch(() => "");
      if (
        bodyText.toLowerCase().includes(siteConfig.interstitialContinueText)
      ) {
        const continueBtn = page
          .getByRole("button", { name: /continue shopping/i })
          .first();
        const continueLink = page
          .getByText("Continue shopping", { exact: true })
          .first();
        if (await continueBtn.count()) {
          await continueBtn.click();
          await page.waitForTimeout(4000);
        } else if (await continueLink.count()) {
          await continueLink.click();
          await page.waitForTimeout(4000);
        }
      }
    }

    const html = await page.content();
    const finalUrl = page.url();
    const httpStatus = response ? response.status() : 200;
    const productData =
      siteKey === "amazon"
        ? await page.evaluate(getAmazonProduct)
        : null;

    const contextCookies = await context.cookies().catch(() => []);
    setSessionCookiesFromPlaywright(siteKey, contextCookies);

    return {
      httpStatus,
      finalUrl,
      html,
      productData,
    };
  } finally {
    signal?.removeEventListener("abort", closeBrowserOnAbort);
    await browser.close();
  }
};

module.exports = {
  isPlaywrightFallbackEnabled,
  fetchHtmlWithPlaywright,
};
