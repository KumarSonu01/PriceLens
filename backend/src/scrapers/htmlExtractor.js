const fs = require("fs");
const path = require("path");
const cheerio = require("cheerio");
const {
  extractAmazonProductFromHtml,
  mapAmazonProduct,
} = require("./amazonProductExtractor");

const DEBUG_DIR = path.resolve(__dirname, "../../debug");

const cleanText = (value) =>
  String(value || "")
    .replace(/\s+/g, " ")
    .trim();

const parseNumericPrice = (value) => {
  if (typeof value === "number") {
    return Number.isFinite(value) && value > 0 ? value : 0;
  }
  const str = String(value || "").replace(/,/g, "");
  const match = str.match(/(\d+(?:\.\d+)?)/);
  if (!match) return 0;
  const num = Number(match[1]);
  return Number.isFinite(num) && num > 0 ? num : 0;
};

const normalizeAmazonImageUrl = (src) =>
  String(src || "").replace(/\._[^.]{1,40}_\./, ".");

const detectUnexpectedRedirect = ({
  requestUrl,
  finalUrl,
  httpStatus,
  config,
}) => {
  if (!finalUrl) return { redirected: false, reason: "" };

  let reqParsed;
  let finalParsed;
  try {
    reqParsed = new URL(requestUrl);
    finalParsed = new URL(finalUrl);
  } catch {
    return { redirected: false, reason: "" };
  }

  const allowedHosts = config?.allowedHosts || [];
  if (
    allowedHosts.length > 0 &&
    !allowedHosts.some(
      (h) =>
        finalParsed.hostname.toLowerCase() === h ||
        finalParsed.hostname.toLowerCase().endsWith(`.${h}`)
    )
  ) {
    return {
      redirected: true,
      reason: `Redirected to unexpected host ${finalParsed.hostname}`,
    };
  }

  const lowerPath = finalParsed.pathname.toLowerCase();
  const redirectPatterns = config?.redirectPathPatterns || [];
  for (const pattern of redirectPatterns) {
    if (lowerPath.includes(pattern)) {
      return {
        redirected: true,
        reason: `Redirected to non-product path (${finalParsed.pathname})`,
      };
    }
  }

  if (
    reqParsed.pathname &&
    reqParsed.pathname !== "/" &&
    finalParsed.pathname === "/"
  ) {
    return {
      redirected: true,
      reason: `Redirected from product URL to site homepage (/)`,
    };
  }

  if (httpStatus >= 300 && httpStatus < 400) {
    return {
      redirected: true,
      reason: `Unresolved HTTP ${httpStatus} redirect`,
    };
  }

  return { redirected: false, reason: "" };
};

const detectChallenge = ({ html = "", finalUrl = "", httpStatus = 200, config }) => {
  const lowerUrl = String(finalUrl || "").toLowerCase();
  const urlPatterns = config?.challengeUrlPatterns || [];
  for (const pattern of urlPatterns) {
    if (lowerUrl.includes(pattern)) {
      return {
        detected: true,
        isContinueInterstitial: false,
        reason: `Challenge URL pattern matched (${pattern})`,
      };
    }
  }

  const $ = cheerio.load(html || "");
  const challengeSelectors = config?.challengeSelectors || [];
  for (const sel of challengeSelectors) {
    if ($(sel).length > 0) {
      return {
        detected: true,
        isContinueInterstitial: false,
        reason: `Challenge selector matched (${sel})`,
      };
    }
  }

  const bodyText = cleanText($("body").text() || html).toLowerCase();
  const titleText = cleanText($("title").text()).toLowerCase();
  const combined = `${titleText} ${bodyText}`;

  if (
    config?.interstitialContinueText &&
    combined.includes(config.interstitialContinueText)
  ) {
    return {
      detected: true,
      isContinueInterstitial: true,
      reason: "Continue shopping interstitial detected",
    };
  }

  const textPatterns = config?.challengeTextPatterns || [];
  for (const pattern of textPatterns) {
    if (combined.includes(pattern)) {
      return {
        detected: true,
        isContinueInterstitial: false,
        reason: `Challenge text pattern matched ("${pattern}")`,
      };
    }
  }

  if (httpStatus === 429) {
    return {
      detected: true,
      isContinueInterstitial: false,
      reason: "HTTP 429 Too Many Requests",
    };
  }

  return {
    detected: false,
    isContinueInterstitial: false,
    reason: "",
  };
};

const isProductType = (typeVal) => {
  if (!typeVal) return false;
  if (Array.isArray(typeVal)) {
    return typeVal.some((t) => isProductType(t));
  }
  const lower = String(typeVal).toLowerCase();
  return lower === "product" || lower === "productgroup";
};

const findJsonLdProduct = (node) => {
  if (!node || typeof node !== "object") return null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findJsonLdProduct(item);
      if (found) return found;
    }
    return null;
  }

  if (isProductType(node["@type"])) {
    return node;
  }

  if (Array.isArray(node["@graph"])) {
    const found = findJsonLdProduct(node["@graph"]);
    if (found) return found;
  }

  if (node.mainEntity) {
    const found = findJsonLdProduct(node.mainEntity);
    if (found) return found;
  }

  return null;
};

const extractFromJsonLd = ($) => {
  const result = {
    title: "",
    brand: "",
    category: "",
    description: "",
    price: 0,
    images: [],
    rating: 0,
    reviewsCount: 0,
  };

  $('script[type="application/ld+json"]').each((_, el) => {
    if (result.title && result.price > 0) return;
    const raw = $(el).contents().text();
    if (!raw) return;

    try {
      const parsed = JSON.parse(raw);
      const product = findJsonLdProduct(parsed);
      if (!product) return;

      if (!result.title && product.name) {
        result.title = cleanText(product.name);
      }

      if (!result.brand && product.brand) {
        result.brand =
          typeof product.brand === "string"
            ? cleanText(product.brand)
            : cleanText(product.brand?.name);
      }

      if (!result.category && product.category) {
        result.category = cleanText(
          Array.isArray(product.category)
            ? product.category[0]
            : product.category
        );
      }

      if (!result.description && product.description) {
        result.description = cleanText(product.description);
      }

      if (result.images.length === 0 && product.image) {
        const rawImages = Array.isArray(product.image)
          ? product.image
          : [product.image];
        result.images = rawImages
          .map((img) =>
            typeof img === "string" ? img : img?.url || img?.contentUrl || ""
          )
          .filter(Boolean);
      }

      if (!result.price && product.offers) {
        const offers = Array.isArray(product.offers)
          ? product.offers
          : [product.offers];
        for (const offer of offers) {
          const candidate =
            offer?.price ??
            offer?.lowPrice ??
            offer?.highPrice ??
            offer?.priceSpecification?.price;
          const parsedPrice = parseNumericPrice(candidate);
          if (parsedPrice > 0) {
            result.price = parsedPrice;
            break;
          }
        }
      }

      if (product.aggregateRating) {
        if (!result.rating) {
          const r = parseFloat(product.aggregateRating.ratingValue);
          if (Number.isFinite(r) && r > 0) result.rating = r;
        }
        if (!result.reviewsCount) {
          const rc = parseInt(
            String(
              product.aggregateRating.reviewCount ??
                product.aggregateRating.ratingCount ??
                ""
            ).replace(/[^0-9]/g, ""),
            10
          );
          if (Number.isFinite(rc) && rc > 0) result.reviewsCount = rc;
        }
      }
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  });

  return result;
};

const getMetaContent = ($, names) => {
  for (const name of names) {
    const el =
      $(`meta[property="${name}"]`).first().attr("content") ||
      $(`meta[name="${name}"]`).first().attr("content");
    if (el && cleanText(el)) {
      return cleanText(el);
    }
  }
  return "";
};

const extractFromOpenGraph = ($) => {
  const title = getMetaContent($, ["og:title", "twitter:title"]);
  const description = getMetaContent($, [
    "og:description",
    "twitter:description",
  ]);
  const brand = getMetaContent($, ["product:brand", "og:brand"]);
  const priceStr = getMetaContent($, [
    "og:price:amount",
    "product:price:amount",
    "og:price",
  ]);

  const images = [];
  $('meta[property="og:image"], meta[property="og:image:url"], meta[name="twitter:image"]').each(
    (_, el) => {
      const content = cleanText($(el).attr("content"));
      if (content && !images.includes(content)) {
        images.push(content);
      }
    }
  );

  return {
    title,
    brand,
    description,
    price: parseNumericPrice(priceStr),
    images,
  };
};

const firstSelectorText = ($, selectors = []) => {
  for (const selector of selectors) {
    const el = $(selector).first();
    if (el.length > 0) {
      const text = cleanText(el.text());
      if (text) return text;
    }
  }
  return "";
};

const extractFromCssSelectors = ($, siteKey, config) => {
  const selectors = config?.selectors || {};

  const title = firstSelectorText($, selectors.title);

  let brand = firstSelectorText($, selectors.brand);
  if (brand && config?.brandStripPatterns) {
    for (const pattern of config.brandStripPatterns) {
      brand = brand.replace(pattern, "");
    }
    brand = cleanText(brand);
  }

  const description = firstSelectorText($, selectors.description);

  const priceText = firstSelectorText($, selectors.price);
  const price = parseNumericPrice(priceText);

  const ratingText = firstSelectorText($, selectors.rating);
  const ratingMatch = ratingText.match(/([0-5](?:\.[0-9])?)/);
  const rating = ratingMatch ? parseFloat(ratingMatch[1]) : 0;

  const reviewsText = firstSelectorText($, selectors.reviewsCount);
  const reviewsMatch = reviewsText.match(/[\d,]+/);
  const reviewsCount = reviewsMatch
    ? parseInt(reviewsMatch[0].replace(/,/g, ""), 10) || 0
    : 0;

  const images = [];
  const pushImage = (src) => {
    if (!src) return;
    let normalized = cleanText(src);
    if (siteKey === "amazon") {
      normalized = normalizeAmazonImageUrl(normalized);
    }
    const lower = normalized.toLowerCase();
    if (
      config?.imageExcludeSubstrings?.some((sub) => lower.includes(sub))
    ) {
      return;
    }
    if (
      config?.imageIncludeSubstrings?.length > 0 &&
      !config.imageIncludeSubstrings.some((sub) => lower.includes(sub))
    ) {
      return;
    }
    if (!images.includes(normalized)) {
      images.push(normalized);
    }
  };

  for (const sel of selectors.mainImages || []) {
    $(sel).each((_, el) => {
      pushImage(
        $(el).attr("src") ||
          $(el).attr("data-src") ||
          $(el).attr("data-old-hires")
      );
    });
  }

  for (const sel of selectors.galleryImages || []) {
    $(sel).each((_, el) => {
      pushImage(
        $(el).attr("src") ||
          $(el).attr("data-src") ||
          $(el).attr("data-old-hires")
      );
    });
  }

  // Specifications
  const specifications = {};
  for (const tableSel of selectors.specTables || []) {
    $(tableSel).each((_, row) => {
      const th = $(row).find("th").first();
      const td = $(row).find("td").first();
      if (th.length && td.length) {
        const key = cleanText(th.text());
        const val = cleanText(td.text());
        if (key && val && !specifications[key]) {
          specifications[key] = val;
        }
        return;
      }

      const cells = $(row)
        .find("td, th")
        .map((__, cell) => cleanText($(cell).text()))
        .get()
        .filter(Boolean);
      if (cells.length >= 2) {
        const key = cells[0];
        const val = cells.slice(1).join(" | ");
        if (key && val && !specifications[key]) {
          specifications[key] = val;
        }
      }
    });
  }

  // Flipkart mobile regex fallback specs
  if (siteKey === "flipkart") {
    const pageText = cleanText($("body").text());
    const memoryMatch = pageText.match(
      /(\d+\s*GB\s*RAM)\s*\|\s*(\d+\s*GB\s*ROM)/i
    );
    if (memoryMatch) {
      specifications.RAM = specifications.RAM || memoryMatch[1];
      specifications.Storage = specifications.Storage || memoryMatch[2];
    }
    const processorMatch = pageText.match(
      /([A-Za-z0-9 -]{1,80}Processor\s*\|\s*[^|\n]{1,80}Clock Speed)/i
    );
    if (processorMatch && !specifications.Processor) {
      specifications.Processor = processorMatch[1].trim();
    }
    const rearCameraMatch = pageText.match(/\d+\s*MP.*?Rear Camera/i);
    if (rearCameraMatch && !specifications.RearCamera) {
      specifications.RearCamera = rearCameraMatch[0];
    }
    const frontCameraMatch = pageText.match(/\d+\s*MP.*?Front Camera/i);
    if (frontCameraMatch && !specifications.FrontCamera) {
      specifications.FrontCamera = frontCameraMatch[0];
    }
    const displayMatch = pageText.match(/\d+(\.\d+)?\s*inch.*?Display/i);
    if (displayMatch && !specifications.Display) {
      specifications.Display = displayMatch[0];
    }
    const batteryMatch = pageText.match(/\d+\s*mAh\s*Battery/i);
    if (batteryMatch && !specifications.Battery) {
      specifications.Battery = batteryMatch[0];
    }
  }

  // Features
  const features = [];
  for (const featSel of selectors.features || []) {
    $(featSel).each((_, el) => {
      const text = cleanText($(el).text());
      if (
        text &&
        text.length > 10 &&
        !text.includes("Make sure this fits") &&
        !features.includes(text)
      ) {
        features.push(text);
      }
    });
    if (features.length >= 10) break;
  }

  Object.entries(specifications)
    .slice(0, 8)
    .forEach(([key, value]) => {
      const feat = `${key}: ${value}`;
      if (!features.includes(feat)) {
        features.push(feat);
      }
    });

  return {
    title,
    brand,
    category: config?.defaultCategory || "General",
    description,
    price,
    images: images.slice(0, 10),
    rating,
    reviewsCount,
    specifications,
    features: features.slice(0, 15),
  };
};

/**
 * Extract product data strictly in order:
 * 1. JSON-LD Product objects
 * 2. Open Graph meta tags (og:title, og:price:amount, etc.)
 * 3. CSS selectors fallback from selectorsConfig
 */
const extractProductData = (html, siteKey, config, { pageUrl = "" } = {}) => {
  const $ = cheerio.load(html || "");

  if (siteKey === "amazon") {
    const amazonProduct = extractAmazonProductFromHtml(
      html,
      pageUrl
    );
    const css = extractFromCssSelectors($, siteKey, config);
    return mapAmazonProduct(
      amazonProduct,
      {
        specifications: css.specifications || {},
        rating: css.rating,
        reviewsCount: css.reviewsCount,
      },
      config?.defaultCategory || "General"
    );
  }

  const jsonLd = extractFromJsonLd($);
  const og = extractFromOpenGraph($);
  const css = extractFromCssSelectors($, siteKey, config);

  const mergedImages = [
    ...new Set([
      ...(jsonLd.images || []),
      ...(og.images || []),
      ...(css.images || []),
    ]),
  ].slice(0, 10);

  return {
    title: jsonLd.title || og.title || css.title || "",
    brand: jsonLd.brand || og.brand || css.brand || "",
    category:
      jsonLd.category || css.category || config?.defaultCategory || "General",
    description: jsonLd.description || og.description || css.description || "",
    features: css.features || [],
    specifications: css.specifications || {},
    images: mergedImages,
    price: jsonLd.price || og.price || css.price || 0,
    rating: jsonLd.rating || css.rating || 0,
    reviewsCount: jsonLd.reviewsCount || css.reviewsCount || 0,
  };
};

const logAndSaveDebug = ({
  source,
  url,
  finalUrl,
  httpStatus,
  html,
  reason,
  debugDir = DEBUG_DIR,
}) => {
  const safeUrl = (value) => {
    try {
      const parsed = new URL(String(value));
      parsed.username = "";
      parsed.password = "";
      parsed.search = "";
      parsed.hash = "";
      return parsed.toString();
    } catch {
      return "[invalid URL]";
    }
  };
  const safeReason = String(reason || "").replace(
    /https?:\/\/[^\s)]+/g,
    (value) => safeUrl(value)
  );

  console.error(`[Scraper:${source}] ${safeReason}`);
  console.error(`[Scraper:${source}] Request URL: ${safeUrl(url)}`);
  console.error(`[Scraper:${source}] Final URL: ${safeUrl(finalUrl || url)}`);
  console.error(`[Scraper:${source}] HTTP Status: ${httpStatus ?? "unknown"}`);
  console.error(`[Scraper:${source}] Body sample: [omitted]`);

  if (process.env.NODE_ENV === "development" && html) {
    try {
      fs.mkdirSync(debugDir, { recursive: true });
      const safeSource = String(source || "scraper")
        .toLowerCase()
        .replace(/[^a-z0-9_-]/g, "");
      const filePath = path.join(
        debugDir,
        `${safeSource}-${Date.now()}.html`
      );
      fs.writeFileSync(filePath, html, "utf8");
      console.error(`[Scraper:${source}] Saved debug HTML to: ${filePath}`);
      return filePath;
    } catch (err) {
      console.error(
        `[Scraper:${source}] Failed to write debug HTML: ${err.message}`
      );
    }
  }
  return null;
};

module.exports = {
  cleanText,
  parseNumericPrice,
  detectUnexpectedRedirect,
  detectChallenge,
  extractFromJsonLd,
  extractFromOpenGraph,
  extractFromCssSelectors,
  extractProductData,
  logAndSaveDebug,
};
