const cheerio = require("cheerio");

const isValidAsin = (value) => {
  if (typeof value !== "string" || value.length !== 10) return false;
  for (const character of value.toUpperCase()) {
    if (
      !(character >= "A" && character <= "Z") &&
      !(character >= "0" && character <= "9")
    ) {
      return false;
    }
  }
  return true;
};

function getAmazonProduct(doc = document, pageUrl = location.href) {
  const getText = (selector) => {
    const element = doc.querySelector(selector);
    const text = element?.innerText || element?.textContent || "";
    return String(text).replace(/\s+/g, " ").trim() || null;
  };

  const getAmazonPrice = () => {
    const containers = [
      "#corePriceDisplay_desktop_feature_div",
      "#apex_desktop",
      "#corePrice_feature_div",
    ];

    for (const selector of containers) {
      const container = doc.querySelector(selector);
      const priceElement = container?.querySelector(".priceToPay.a-price");
      if (!priceElement) continue;

      const wholeText =
        priceElement.querySelector(".a-price-whole")?.textContent?.trim() || "";
      if (!wholeText) continue;

      const fractionText =
        priceElement
          .querySelector(".a-price-fraction")
          ?.textContent?.trim() || "00";
      const offscreenText =
        priceElement.querySelector(".a-offscreen")?.textContent?.trim() || "";
      const currency =
        priceElement.querySelector(".a-price-symbol")?.textContent?.trim() ||
        offscreenText.match(/[₹$£€]/)?.[0] ||
        null;

      const whole = wholeText.replace(/[^0-9]/g, "");
      const fraction = fractionText.replace(/[^0-9]/g, "");
      if (!whole || !currency || !/^\d{1,2}$/.test(fraction)) continue;

      const price = Number(`${whole}.${fraction.padEnd(2, "0")}`);
      if (!Number.isFinite(price) || price <= 0) continue;

      return {
        success: true,
        price,
        currency,
        formattedPrice: `${currency}${price.toLocaleString("en-IN", {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })}`,
        source: selector,
      };
    }

    return {
      success: false,
      price: null,
      currency: null,
      formattedPrice: null,
      source: null,
    };
  };

  const brandText = getText("#bylineInfo");
  const brand =
    brandText
      ?.replace(/^Visit the\s+/i, "")
      .replace(/\s+Store$/i, "")
      .replace(/^Brand:\s*/i, "")
      .trim() || null;

  const descriptionSelectors = [
    "#productDescription",
    "#productDescription_feature_div",
    "#bookDescription_feature_div",
    "#aplus_feature_div",
    "#dpx-product-description_feature_div",
  ];
  let description = null;
  for (const selector of descriptionSelectors) {
    description = getText(selector);
    if (description) break;
  }

  const features = [...doc.querySelectorAll("#feature-bullets ul li")]
    .map((element) =>
      String(element.innerText || element.textContent || "")
        .replace(/\s+/g, " ")
        .trim()
    )
    .filter((text) => text && !/^(see more|see less)$/i.test(text));

  const getImageUrl = (image) =>
    image?.getAttribute("data-old-hires") ||
    image?.getAttribute("src") ||
    null;
  const normalizeImageUrl = (imageUrl) =>
    String(imageUrl || "").replace(/\._[^.]{1,40}_\./, ".");

  const primaryImageElement = doc.querySelector("#landingImage");
  let image = getImageUrl(primaryImageElement);
  const dynamicImages =
    primaryImageElement?.getAttribute("data-a-dynamic-image") || "";
  if (!image && dynamicImages) {
    try {
      image = Object.keys(JSON.parse(dynamicImages))[0] || null;
    } catch {
      image = null;
    }
  }
  image = normalizeImageUrl(image);

  const images = [...doc.querySelectorAll("#altImages img")]
    .map(getImageUrl)
    .filter(Boolean)
    .map(normalizeImageUrl)
    .filter((url, index, all) => all.indexOf(url) === index);
  if (image && !images.includes(image)) images.unshift(image);

  const rawAsin =
    doc.querySelector("#ASIN")?.value ||
    doc.querySelector("#dp[data-asin]")?.getAttribute("data-asin") ||
    null;
  const asinFromDom =
    typeof rawAsin === "string" && isValidAsin(rawAsin.trim())
      ? rawAsin.trim().toUpperCase()
      : null;
  let asinFromUrl = null;
  try {
    const pathSegments = new URL(pageUrl).pathname.split("/").filter(Boolean);
    for (const [index, segment] of pathSegments.entries()) {
      const previousSegment = pathSegments
        .slice(Math.max(index - 1, 0), index)
        .at(0);
      const candidate = pathSegments.slice(index + 1, index + 2).at(0);
      if (
        segment.toLowerCase() === "dp" ||
        (segment.toLowerCase() === "product" &&
          previousSegment?.toLowerCase() === "gp")
      ) {
        if (isValidAsin(candidate)) {
          asinFromUrl = candidate.toUpperCase();
          break;
        }
      }
    }
  } catch {
    asinFromUrl = null;
  }
  const asin = asinFromDom || asinFromUrl || null;
  const ratingText =
    doc.querySelector("#acrPopover")?.getAttribute("title") ||
    getText('[data-hook="rating-out-of-text"]') ||
    null;
  const parsedRating = Number.parseFloat(ratingText || "");
  const rating =
    Number.isFinite(parsedRating) && parsedRating >= 0 && parsedRating <= 5
      ? parsedRating
      : 0;
  const reviewsText = getText("#acrCustomerReviewText") || "";
  const reviewsMatch = reviewsText.match(/[\d,]+/);
  const availability = getText("#availability");
  let inStock = null;
  if (
    availability &&
    /currently unavailable|out of stock|temporarily unavailable|not available/i.test(
      availability
    )
  ) {
    inStock = false;
  } else if (
    availability &&
    /\bin stock\b|available now|usually ships/i.test(availability)
  ) {
    inStock = true;
  }
  const price = getAmazonPrice();
  const title = getText("#productTitle");

  return {
    success: Boolean(title && asin && price.success),
    marketplace: "Amazon",
    title,
    brand,
    asin,
    url: pageUrl,
    price,
    currency: price.currency,
    availability,
    inStock,
    rating,
    ratingText,
    reviewsCount: reviewsMatch
      ? Number.parseInt(reviewsMatch[0].replace(/,/g, ""), 10) || 0
      : 0,
    description,
    features,
    image: image || null,
    images,
  };
}

const createCheerioDocument = ($) => {
  const wrap = (element) => {
    if (!element || element.length === 0) return null;
    const visibleText = () => {
      const clone = element.clone();
      clone.find("script, style, noscript").remove();
      return clone.text();
    };
    return {
      get innerText() {
        return visibleText();
      },
      get textContent() {
        return visibleText();
      },
      get value() {
        return element.attr("value");
      },
      querySelector: (selector) => wrap(element.find(selector).first()),
      getAttribute: (name) => element.attr(name) || null,
    };
  };

  return {
    querySelector: (selector) => wrap($(selector).first()),
    querySelectorAll: (selector) =>
      $(selector)
        .map((_, element) => wrap($(element)))
        .get(),
  };
};

const extractAmazonProductFromHtml = (html, pageUrl) => {
  const $ = cheerio.load(html || "");
  return getAmazonProduct(createCheerioDocument($), pageUrl);
};

const mapAmazonProduct = (
  amazonProduct,
  { specifications = {}, rating = 0, reviewsCount = 0 } = {},
  category = "General"
) => {
  const features = [...new Set([
    ...(amazonProduct?.features || []),
    ...Object.entries(specifications).map(([key, value]) => `${key}: ${value}`),
  ])].slice(0, 15);

  return {
    extractionSuccess: Boolean(amazonProduct?.success),
    marketplace: amazonProduct?.marketplace || "Amazon",
    asin: amazonProduct?.asin || null,
    currency: amazonProduct?.currency || null,
    formattedPrice: amazonProduct?.price?.formattedPrice || null,
    priceSource: amazonProduct?.price?.source || null,
    availability: amazonProduct?.availability || null,
    inStock: amazonProduct?.inStock ?? null,
    title: amazonProduct?.title || "",
    brand: amazonProduct?.brand || "",
    category,
    description: amazonProduct?.description || "",
    features,
    specifications,
    images: amazonProduct?.images || [],
    price: amazonProduct?.price?.price || 0,
    rating: amazonProduct?.rating || rating || 0,
    reviewsCount: amazonProduct?.reviewsCount || reviewsCount || 0,
  };
};

module.exports = {
  getAmazonProduct,
  extractAmazonProductFromHtml,
  mapAmazonProduct,
};
