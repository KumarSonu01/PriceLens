const dns = require("dns").promises;
const net = require("net");
const { RedirectError } = require("../scrapers/scraperErrors");

const ipv4ToInt = (ip) => {
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((p) => Number.isNaN(p) || p < 0 || p > 255)) {
    return null;
  }
  return (
    ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0
  );
};

const isInCidr4 = (ipInt, baseStr, maskBits) => {
  const baseInt = ipv4ToInt(baseStr);
  if (baseInt === null) return false;
  const mask = maskBits === 0 ? 0 : (~0 << (32 - maskBits)) >>> 0;
  return (ipInt & mask) === (baseInt & mask);
};

const BLOCKED_IPV4_CIDRS = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
];

const isPrivateOrReservedIp = (rawIp) => {
  if (!rawIp || typeof rawIp !== "string") return true;
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, "");
  const ipVersion = net.isIP(ip);
  if (ipVersion === 0) return true;

  if (ipVersion === 4) {
    const ipInt = ipv4ToInt(ip);
    if (ipInt === null) return true;
    return BLOCKED_IPV4_CIDRS.some(([base, bits]) =>
      isInCidr4(ipInt, base, bits)
    );
  }

  // IPv6 checks
  if (ip === "::" || ip === "::1") return true;
  if (ip.startsWith("::ffff:")) {
    const v4 = ip.slice(7);
    if (net.isIPv4(v4)) {
      return isPrivateOrReservedIp(v4);
    }
    // Handle hex-encoded ::ffff:7f00:1
    const hexParts = v4.split(":");
    if (hexParts.length === 2) {
      const hi = parseInt(hexParts[0], 16);
      const lo = parseInt(hexParts[1], 16);
      if (!Number.isNaN(hi) && !Number.isNaN(lo)) {
        const reconstructed = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
        return isPrivateOrReservedIp(reconstructed);
      }
    }
  }
  const firstHextet = parseInt(ip.split(":")[0] || "0", 16);
  if (ip.startsWith("fe80:") || (firstHextet >= 0xfe80 && firstHextet <= 0xfebf)) {
    return true; // Link-local
  }
  if (ip.startsWith("fc") || ip.startsWith("fd")) {
    return true; // Unique local
  }
  if (ip.startsWith("ff")) {
    return true; // Multicast
  }
  return false;
};

const isAllowedHostname = (hostname, allowedHosts = []) => {
  const lower = String(hostname || "").toLowerCase();
  if (!lower || net.isIP(lower) !== 0 || lower === "localhost") {
    return false;
  }
  if (!allowedHosts || allowedHosts.length === 0) {
    return false;
  }
  return allowedHosts.some(
    (allowed) => lower === allowed || lower.endsWith(`.${allowed}`)
  );
};

const validateScraperUrl = async (
  rawUrl,
  allowedHosts,
  { source = "Scraper", dnsLookup = (host) => dns.lookup(host, { all: true }) } = {}
) => {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new RedirectError(`${source} rejected malformed URL.`, {
      source,
      url: String(rawUrl || ""),
      statusCode: 400,
    });
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new RedirectError(
      `${source} blocked disallowed URL scheme: ${parsed.protocol}`,
      { source, url: rawUrl, statusCode: 400 }
    );
  }

  if (parsed.username || parsed.password) {
    throw new RedirectError(`${source} rejected URL containing credentials.`, {
      source,
      url: rawUrl,
      statusCode: 400,
    });
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!isAllowedHostname(hostname, allowedHosts)) {
    throw new RedirectError(
      `${source} blocked unapproved hostname: ${hostname}`,
      { source, url: rawUrl, finalUrl: rawUrl, statusCode: 400 }
    );
  }

  let records;
  try {
    records = await dnsLookup(hostname);
  } catch {
    throw new RedirectError(
      `${source} could not resolve hostname: ${hostname}`,
      { source, url: rawUrl, finalUrl: rawUrl, statusCode: 400 }
    );
  }

  const list = Array.isArray(records) ? records : [records];
  if (list.length === 0) {
    throw new RedirectError(
      `${source} DNS returned no addresses for ${hostname}`,
      { source, url: rawUrl, finalUrl: rawUrl, statusCode: 400 }
    );
  }

  for (const rec of list) {
    const address = typeof rec === "string" ? rec : rec?.address;
    if (isPrivateOrReservedIp(address)) {
      throw new RedirectError(
        `${source} blocked SSRF target resolving to private or loopback IP (${address})`,
        { source, url: rawUrl, finalUrl: rawUrl, statusCode: 403 }
      );
    }
  }

  return parsed;
};

module.exports = {
  isPrivateOrReservedIp,
  isAllowedHostname,
  validateScraperUrl,
};
