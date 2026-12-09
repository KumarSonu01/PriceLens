const { RedirectError } = require("./scraperErrors");
const { validateScraperUrl, isAllowedHostname } = require("../utils/ssrfGuard");

const USER_AGENTS = [
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36",
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36",
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36",
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36",
];

// Per-site cookie jar for session reuse
const sessionCookies = new Map();

// Per-site timestamp of last outgoing request for randomized rate-limit delay
const lastRequestBySite = new Map();

// Short-TTL in-memory result cache
const resultCache = new Map();

const getCacheTtlMs = () => {
  const raw = Number(process.env.SCRAPER_CACHE_TTL_MS);
  return Number.isFinite(raw) && raw >= 0 ? raw : 5 * 60 * 1000;
};

const getDelayBounds = () => {
  const isTest = process.env.NODE_ENV === "test";
  const rawMin = process.env.SCRAPER_MIN_DELAY_MS;
  const rawMax = process.env.SCRAPER_MAX_DELAY_MS;
  const min =
    rawMin !== undefined && Number.isFinite(Number(rawMin))
      ? Math.max(0, Number(rawMin))
      : isTest
        ? 0
        : 1000;
  const max =
    rawMax !== undefined && Number.isFinite(Number(rawMax))
      ? Math.max(min, Number(rawMax))
      : isTest
        ? 0
        : 2500;
  return { min, max };
};

const pickUserAgent = () => {
  const idx = Math.floor(Math.random() * USER_AGENTS.length);
  return USER_AGENTS[idx];
};

const buildBrowserHeaders = (siteKey, extra = {}) => {
  const cookieHeader = getCookieHeader(siteKey);
  const headers = {
    "User-Agent": pickUserAgent(),
    Accept:
      "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8",
    "Accept-Language": "en-IN,en-GB;q=0.9,en-US;q=0.8,en;q=0.7",
    "Accept-Encoding": "gzip, deflate, br",
    "Cache-Control": "no-cache",
    Pragma: "no-cache",
    "Upgrade-Insecure-Requests": "1",
    "Sec-Fetch-Dest": "document",
    "Sec-Fetch-Mode": "navigate",
    "Sec-Fetch-Site": "none",
    "Sec-Fetch-User": "?1",
    ...extra,
  };
  if (cookieHeader) {
    headers.Cookie = cookieHeader;
  }
  return headers;
};

const getSiteJar = (siteKey) => {
  if (!sessionCookies.has(siteKey)) {
    sessionCookies.set(siteKey, new Map());
  }
  return sessionCookies.get(siteKey);
};

const storeCookiesFromHeaders = (siteKey, headers) => {
  if (!headers) return;
  let setCookies = [];
  if (typeof headers.getSetCookie === "function") {
    setCookies = headers.getSetCookie();
  } else {
    const raw =
      typeof headers.get === "function"
        ? headers.get("set-cookie")
        : headers["set-cookie"];
    if (Array.isArray(raw)) {
      setCookies = raw;
    } else if (typeof raw === "string" && raw.trim()) {
      setCookies = [raw];
    }
  }

  if (setCookies.length === 0) return;

  const jar = getSiteJar(siteKey);
  for (const cookieStr of setCookies) {
    const firstPart = String(cookieStr).split(";")[0];
    const eqIndex = firstPart.indexOf("=");
    if (eqIndex > 0) {
      const name = firstPart.slice(0, eqIndex).trim();
      const value = firstPart.slice(eqIndex + 1).trim();
      if (name) {
        jar.set(name, value);
      }
    }
  }
};

const getCookieHeader = (siteKey) => {
  const jar = sessionCookies.get(siteKey);
  if (!jar || jar.size === 0) return "";
  return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
};

const getSessionCookieObjects = (siteKey, domain) => {
  const jar = sessionCookies.get(siteKey);
  if (!jar || jar.size === 0 || !domain) return [];
  return [...jar.entries()].map(([name, value]) => ({
    name,
    value,
    domain,
    path: "/",
  }));
};

const setSessionCookiesFromPlaywright = (siteKey, cookies = []) => {
  const jar = getSiteJar(siteKey);
  for (const c of cookies) {
    if (c?.name) {
      jar.set(c.name, c.value ?? "");
    }
  }
};

const clearCookies = (siteKey) => {
  if (siteKey) {
    sessionCookies.delete(siteKey);
  } else {
    sessionCookies.clear();
  }
};

const waitForRateLimit = async (siteKey) => {
  const { min, max } = getDelayBounds();
  if (max <= 0) return;

  const last = lastRequestBySite.get(siteKey) || 0;
  const targetDelay =
    min + Math.floor(Math.random() * (max - min + 1));
  const elapsed = Date.now() - last;
  const remaining = targetDelay - elapsed;

  if (remaining > 0) {
    await new Promise((resolve) => setTimeout(resolve, remaining));
  }
  lastRequestBySite.set(siteKey, Date.now());
};

const resetRateLimits = () => {
  lastRequestBySite.clear();
};

const normalizeCacheKey = (siteKey, url) => `${siteKey}:${String(url).trim()}`;

const getCachedResult = (siteKey, url) => {
  const key = normalizeCacheKey(siteKey, url);
  const entry = resultCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    resultCache.delete(key);
    return null;
  }
  return entry.value;
};

const setCachedResult = (siteKey, url, value) => {
  const ttl = getCacheTtlMs();
  if (ttl <= 0) return;
  const key = normalizeCacheKey(siteKey, url);
  resultCache.set(key, {
    value,
    expiresAt: Date.now() + ttl,
  });
};

const clearCache = () => {
  resultCache.clear();
};

const getCacheSize = () => resultCache.size;

const isAllowedHost = (hostname, allowedHosts = []) => {
  if (!allowedHosts || allowedHosts.length === 0) return true;
  const lower = String(hostname || "").toLowerCase();
  return allowedHosts.some(
    (allowed) => lower === allowed || lower.endsWith(`.${allowed}`)
  );
};

const fetchHtmlWithSession = async (
  url,
  siteKey,
  siteConfig,
  {
    timeoutMs = 20000,
    maxRedirects = 5,
    fetchImpl = fetch,
    dnsLookup,
    signal,
  } = {}
) => {
  const validateTarget = async (targetUrl) => {
    const isRealFetch = fetchImpl === fetch;
    if (isRealFetch || typeof dnsLookup === "function") {
      await validateScraperUrl(targetUrl, siteConfig.allowedHosts, {
        source: siteConfig.source,
        dnsLookup,
      });
      return;
    }
    const parsed = new URL(targetUrl);
    if (
      (parsed.protocol !== "https:" && parsed.protocol !== "http:") ||
      !isAllowedHostname(parsed.hostname, siteConfig.allowedHosts)
    ) {
      throw new RedirectError(
        `${siteConfig.source} blocked unapproved URL: ${targetUrl}`,
        {
          source: siteConfig.source,
          url,
          finalUrl: targetUrl,
          statusCode: 403,
        }
      );
    }
  };

  let currentUrl = url;
  const redirectChain = [];

  for (let hop = 0; hop <= maxRedirects; hop++) {
    await validateTarget(currentUrl);

    const controller = new AbortController();
    const abortFromCaller = () => controller.abort();
    if (signal?.aborted) {
      controller.abort();
    } else {
      signal?.addEventListener("abort", abortFromCaller, { once: true });
    }
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    let response;
    try {
      const headers = buildBrowserHeaders(siteKey);
      response = await fetchImpl(currentUrl, {
        method: "GET",
        headers,
        redirect: "manual",
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abortFromCaller);
    }

    storeCookiesFromHeaders(siteKey, response.headers);

    const status = response.status;
    if (status >= 300 && status < 400) {
      const location = response.headers.get("location");
      if (!location) {
        throw new RedirectError(
          `${siteConfig.source} returned HTTP ${status} redirect without a Location header.`,
          {
            source: siteConfig.source,
            url,
            finalUrl: currentUrl,
            httpStatus: status,
          }
        );
      }

      const nextUrl = new URL(location, currentUrl).toString();
      redirectChain.push({ status, from: currentUrl, to: nextUrl });

      await validateTarget(nextUrl);

      currentUrl = nextUrl;
      continue;
    }

    const html = await response.text();
    return {
      httpStatus: status,
      finalUrl: response.url || currentUrl,
      html,
      redirectChain,
    };
  }

  throw new RedirectError(
    `${siteConfig.source} exceeded maximum redirects (${maxRedirects}) starting from ${url}.`,
    {
      source: siteConfig.source,
      url,
      finalUrl: currentUrl,
      httpStatus: 310,
    }
  );
};

module.exports = {
  buildBrowserHeaders,
  storeCookiesFromHeaders,
  getCookieHeader,
  getSessionCookieObjects,
  setSessionCookiesFromPlaywright,
  clearCookies,
  waitForRateLimit,
  resetRateLimits,
  getCachedResult,
  setCachedResult,
  clearCache,
  getCacheSize,
  isAllowedHost,
  fetchHtmlWithSession,
};
