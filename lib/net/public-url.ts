import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

const FETCH_TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 3;

const BLOCKED_HOSTS = new Set([
  "localhost",
  "metadata.google.internal",
  "metadata.google",
  "kubernetes.default",
  "kubernetes.default.svc",
]);

const parseV4 = (ip: string): [number, number, number, number] | null => {
  const parts = ip.split(".");
  if (parts.length !== 4) {
    return null;
  }
  const octets: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/u.test(part)) {
      return null;
    }
    const octet = Number(part);
    if (octet > 255) {
      return null;
    }
    octets.push(octet);
  }
  return octets as [number, number, number, number];
};

const inRange = (value: number, min: number, max: number): boolean =>
  value >= min && value <= max;

const isReservedV4 = (a: number, b: number, c: number): boolean =>
  (a === 192 && b === 0 && (c === 0 || c === 2)) ||
  (a === 198 && b === 51 && c === 100) ||
  (a === 203 && b === 0 && c === 113);

const isPrivateV4 = (a: number, b: number): boolean =>
  a === 10 ||
  (a === 172 && inRange(b, 16, 31)) ||
  (a === 192 && b === 168) ||
  (a === 100 && inRange(b, 64, 127)) ||
  (a === 198 && inRange(b, 18, 19));

const isBlockedIpv4 = (ip: string): boolean => {
  const octets = parseV4(ip);
  if (!octets) {
    return true;
  }
  const [a, b, c] = octets;
  return (
    a === 0 ||
    a === 127 ||
    a >= 224 ||
    (a === 169 && b === 254) ||
    isPrivateV4(a, b) ||
    isReservedV4(a, b, c)
  );
};

const MAPPED_V4 = /^::ffff:(?<ipv4>\d+\.\d+\.\d+\.\d+)$/u;

const isBlockedIpv6 = (ip: string): boolean => {
  const normalized = ip.toLowerCase();
  if (normalized === "::" || normalized === "::1") {
    return true;
  }
  const mapped = MAPPED_V4.exec(normalized)?.groups?.ipv4;
  if (mapped) {
    return isBlockedIpv4(mapped);
  }
  return (
    normalized.startsWith("fc") ||
    normalized.startsWith("fd") ||
    normalized.startsWith("fe8") ||
    normalized.startsWith("fe9") ||
    normalized.startsWith("fea") ||
    normalized.startsWith("feb") ||
    normalized.startsWith("ff")
  );
};

export const isBlockedIp = (ip: string): boolean => {
  const version = isIP(ip);
  if (version === 4) {
    return isBlockedIpv4(ip);
  }
  if (version === 6) {
    return isBlockedIpv6(ip);
  }
  return true;
};

const hostnameOf = (url: URL): string =>
  url.hostname.replaceAll(/^\[|\]$/gu, "");

export const isBlockedHostname = (hostname: string): boolean => {
  const host = hostname.toLowerCase();
  if (BLOCKED_HOSTS.has(host) || host.endsWith(".localhost")) {
    return true;
  }
  const version = isIP(host);
  if (version !== 0) {
    return isBlockedIp(host);
  }
  return false;
};

export const assertPublicHttpsUrl = (value: string, httpsOnly = true): URL => {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("Give a valid https URL");
  }
  if (httpsOnly) {
    if (url.protocol !== "https:") {
      throw new Error("Only https URLs are allowed");
    }
  } else if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("Give an http(s) URL");
  }
  if (url.username || url.password) {
    throw new Error("URLs with credentials are not allowed");
  }
  if (isBlockedHostname(hostnameOf(url))) {
    throw new Error("URL points to a private address");
  }
  return url;
};

const resolvePublic = async (url: URL): Promise<void> => {
  const host = hostnameOf(url);
  if (isIP(host) !== 0) {
    if (isBlockedIp(host)) {
      throw new Error("URL points to a private address");
    }
    return;
  }
  const addresses = await lookup(host, { all: true, verbatim: true });
  if (addresses.length === 0) {
    throw new Error("Couldn't resolve the URL");
  }
  for (const { address } of addresses) {
    if (isBlockedIp(address)) {
      throw new Error("URL points to a private address");
    }
  }
};

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

const fetchHop = async (
  url: URL,
  options: { httpsOnly: boolean; maxBytes: number },
  remaining: number
): Promise<Uint8Array> => {
  await resolvePublic(url);
  const response = await fetch(url, {
    headers: { Accept: "image/*,*/*;q=0.8" },
    redirect: "manual",
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (REDIRECT_STATUSES.has(response.status)) {
    if (remaining <= 0) {
      throw new Error("Too many redirects");
    }
    const location = response.headers.get("location");
    if (!location) {
      throw new Error(`Couldn't download image (${response.status})`);
    }
    return fetchHop(
      assertPublicHttpsUrl(new URL(location, url).href, options.httpsOnly),
      options,
      remaining - 1
    );
  }
  if (!response.ok) {
    throw new Error(`Couldn't download image (${response.status})`);
  }
  const length = Number(response.headers.get("content-length") ?? 0);
  if (length > options.maxBytes) {
    throw new Error("Image is over 25 MB");
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength > options.maxBytes) {
    throw new Error("Image is over 25 MB");
  }
  return bytes;
};

export const fetchPublicBytes = (
  source: string,
  options: { httpsOnly?: boolean; maxBytes: number }
): Promise<Uint8Array> => {
  const httpsOnly = options.httpsOnly ?? true;
  return fetchHop(
    assertPublicHttpsUrl(source, httpsOnly),
    { httpsOnly, maxBytes: options.maxBytes },
    MAX_REDIRECTS
  );
};
