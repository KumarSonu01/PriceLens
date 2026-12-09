const SHARED_CHALLENGE_TEXT_PATTERNS = [
  "enter the characters you see",
  "robot check",
  "sorry, we just need to make sure you're not a robot",
  "type the characters you see in this image",
  "automated access",
  "are you a human",
  "verify you are human",
  "unusual traffic",
  "enable javascript and cookies to continue",
  "attention required! | cloudflare",
  "just a moment...",
  "access denied",
  "too many requests",
];

const SHARED_CHALLENGE_URL_PATTERNS = [
  "/errors/validatecaptcha",
  "/captcha",
  "validatecaptcha",
];

const SHARED_CHALLENGE_SELECTORS = [
  'form[action*="validateCaptcha"]',
  "#captchacharacters",
  ".g-recaptcha",
  "#cf-challenge-running",
  '[data-captcha="true"]',
];

const SHARED_REDIRECT_PATH_PATTERNS = [
  "/ap/signin",
  "/login",
  "/account/login",
  "/auth/",
  "/errors/",
  "/404",
];

const SCRAPER_SELECTORS = {
  amazon: {
    source: "Amazon",
    defaultCategory: "General",
    allowedHosts: [
      "amazon.in",
      "www.amazon.in",
      "m.amazon.in",
      "amzn.in",
      "amzn.to",
    ],
    selectors: {
      title: [
        "#productTitle",
        "#title span",
        "h1#title",
        "h1 span#productTitle",
        "span#productTitle",
      ],
      price: [
        ".priceToPay .a-offscreen",
        "#corePrice_feature_div .a-offscreen",
        "#corePriceDisplay_desktop_feature_div .a-offscreen",
        "#apex_desktop .a-offscreen",
        ".a-price .a-offscreen",
        ".a-price-whole",
      ],
      brand: ["#bylineInfo", "a#bylineInfo", "#brand"],
      description: ["#productDescription", "#feature-bullets"],
      rating: [
        "#acrPopover",
        '[data-hook="rating-out-of-text"]',
        "span.a-icon-alt",
      ],
      reviewsCount: [
        "#acrCustomerReviewText",
        '[data-hook="total-review-count"]',
      ],
      mainImages: ["#landingImage", "#imgTagWrapperId img"],
      galleryImages: ["#altImages img"],
      specTables: [
        "#productDetails_techSpec_section_1 tr",
        "#productDetails_detailBullets_sections1 tr",
        ".a-keyvalue tr",
      ],
      features: ["#feature-bullets li span"],
    },
    imageExcludeSubstrings: ["video", "play-icon", "sprite"],
    brandStripPatterns: [/visit the /gi, / store/gi, /brand:/gi],
    challengeTextPatterns: [
      ...SHARED_CHALLENGE_TEXT_PATTERNS,
      "click the button below to continue shopping",
    ],
    challengeUrlPatterns: SHARED_CHALLENGE_URL_PATTERNS,
    challengeSelectors: SHARED_CHALLENGE_SELECTORS,
    redirectPathPatterns: SHARED_REDIRECT_PATH_PATTERNS,
    interstitialContinueText: "click the button below to continue shopping",
  },

  flipkart: {
    source: "Flipkart",
    defaultCategory: "General",
    allowedHosts: [
      "flipkart.com",
      "www.flipkart.com",
      "dl.flipkart.com",
      "m.flipkart.com",
    ],
    selectors: {
      title: [
        "h1 span.VU-ZEz",
        "span.VU-ZEz",
        "span.B_NuCI",
        "h1._6EBuvT",
        "h1",
      ],
      price: [
        "div.Nx9bqj.CxhGGd",
        "div.Nx9bqj",
        "div._30jeq3._16Jk6d",
        "div._30jeq3",
        "div._25b18c",
        "div._1_WHN1",
      ],
      brand: ["a._2whKao", "span.G6XhRU", "span.mEh187"],
      description: [
        "div._1mXcCf",
        "div._2418kt",
        "div._3WHvuP",
        "div.Xbd0Sd",
      ],
      rating: ["div.XQDdHH", "div._3LWZlK"],
      reviewsCount: ["span.Wphh3N", "span._2_R_DZ"],
      mainImages: ["img.DByuf4", "img._396cs4", "img._2r_T1I"],
      galleryImages: ["img"],
      specTables: ["table tr"],
      features: [
        "ul._2418kt li",
        "div._2418kt li",
        "div._1AN87F li",
      ],
    },
    imageIncludeSubstrings: ["rukminim", "flipkart"],
    imageExcludeSubstrings: ["sprite", "placeholder", "logo", "svg"],
    challengeTextPatterns: [
      ...SHARED_CHALLENGE_TEXT_PATTERNS,
      "something went wrong",
    ],
    challengeUrlPatterns: SHARED_CHALLENGE_URL_PATTERNS,
    challengeSelectors: SHARED_CHALLENGE_SELECTORS,
    redirectPathPatterns: SHARED_REDIRECT_PATH_PATTERNS,
  },

  zepto: {
    source: "Zepto",
    defaultCategory: "General",
    allowedHosts: [
      "zeptonow.com",
      "www.zeptonow.com",
      "zepto.com",
      "www.zepto.com",
    ],
    selectors: {
      title: [
        'h1[data-testid="pdp-product-name"]',
        'h1[class*="ProductTitle"]',
        'h1[class*="product-title"]',
        "main h1",
        "h1",
      ],
      price: [
        '[data-testid="pdp-product-price"]',
        'span[data-testid="product-price"]',
        '[class*="SellingPrice"]',
        '[class*="OfferPrice"]',
        'h4[class*="price"]',
      ],
      brand: [
        '[data-testid="pdp-brand-name"]',
        'a[class*="brand"]',
        '[class*="BrandName"]',
      ],
      description: [
        '[data-testid="pdp-product-description"]',
        '[class*="ProductDescription"]',
        '[class*="product-description"]',
      ],
      rating: ['[data-testid="pdp-rating"]', '[class*="RatingBadge"]'],
      reviewsCount: [
        '[data-testid="pdp-review-count"]',
        '[class*="ReviewCount"]',
      ],
      mainImages: [
        '[data-testid="pdp-image"] img',
        'img[data-testid="product-image"]',
      ],
      galleryImages: ['[data-testid="pdp-image-gallery"] img', "main img"],
      specTables: ['[data-testid="pdp-highlights"] tr', "table tr"],
      features: [
        '[data-testid="pdp-highlights"] li',
        '[class*="Highlights"] li',
      ],
    },
    imageExcludeSubstrings: ["sprite", "placeholder", "logo", "icon", "svg"],
    challengeTextPatterns: SHARED_CHALLENGE_TEXT_PATTERNS,
    challengeUrlPatterns: SHARED_CHALLENGE_URL_PATTERNS,
    challengeSelectors: SHARED_CHALLENGE_SELECTORS,
    redirectPathPatterns: SHARED_REDIRECT_PATH_PATTERNS,
  },

  blinkit: {
    source: "Blinkit",
    defaultCategory: "General",
    allowedHosts: [
      "blinkit.com",
      "www.blinkit.com",
      "grofers.com",
      "www.grofers.com",
    ],
    selectors: {
      title: [
        'h1[class*="ProductInfoCard"]',
        'div[class*="ProductTitle"]',
        'h1[data-testid="product-name"]',
        "main h1",
        "h1",
      ],
      price: [
        'div[class*="ProductVariants__Price"]',
        'span[data-testid="product-price"]',
        'div[class*="Price__PriceText"]',
        '[class*="selling-price"]',
      ],
      brand: [
        'a[class*="BrandLink"]',
        '[data-testid="product-brand"]',
        '[class*="BrandName"]',
      ],
      description: [
        'div[class*="ProductDetails__Description"]',
        '[data-testid="product-description"]',
        '[class*="product-details"]',
      ],
      rating: ['[data-testid="product-rating"]', '[class*="Rating__Score"]'],
      reviewsCount: [
        '[data-testid="product-review-count"]',
        '[class*="Rating__Count"]',
      ],
      mainImages: [
        'div[class*="ProductCarousel"] img',
        'img[data-testid="product-image"]',
      ],
      galleryImages: ["main img"],
      specTables: ['div[class*="ProductAttributes"] tr', "table tr"],
      features: [
        'div[class*="ProductAttributes"] li',
        '[class*="KeyFeatures"] li',
      ],
    },
    imageExcludeSubstrings: ["sprite", "placeholder", "logo", "icon", "svg"],
    challengeTextPatterns: SHARED_CHALLENGE_TEXT_PATTERNS,
    challengeUrlPatterns: SHARED_CHALLENGE_URL_PATTERNS,
    challengeSelectors: SHARED_CHALLENGE_SELECTORS,
    redirectPathPatterns: SHARED_REDIRECT_PATH_PATTERNS,
  },
};

module.exports = {
  SCRAPER_SELECTORS,
  SHARED_CHALLENGE_TEXT_PATTERNS,
  SHARED_CHALLENGE_URL_PATTERNS,
  SHARED_CHALLENGE_SELECTORS,
  SHARED_REDIRECT_PATH_PATTERNS,
};
