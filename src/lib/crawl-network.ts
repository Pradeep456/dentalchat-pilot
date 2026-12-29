import { lookup } from "node:dns/promises";
import { request as requestHttp } from "node:http";
import { request as requestHttps } from "node:https";
import { BlockList, isIP } from "node:net";

const MAX_BYTES = 3_000_000;
const blocked = new BlockList();
for (const [address, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16],
  ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 3], ["168.63.129.16", 32],
] as const) blocked.addSubnet(address, prefix, "ipv4");
for (const [address, prefix] of [
  ["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20],
] as const) blocked.addSubnet(address, prefix, "ipv6");
const globalIPv6 = new BlockList();
globalIPv6.addSubnet("2000::", 3, "ipv6");

export class CrawlError extends Error {}

export function isPublicAddress(address: string) {
  const type = isIP(address);
  return type === 4 ? !blocked.check(address, "ipv4") :
    type === 6 && globalIPv6.check(address, "ipv6") && !blocked.check(address, "ipv6");
}

function isDemoPath(url: URL) {
  return !/%(?:2e|2f|5c|25)/i.test(url.pathname) &&
    (url.pathname === "/demo-site" || url.pathname.startsWith("/demo-site/"));
}

export function isOwnDemoUrl(url: URL) {
  const app = new URL(process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000");
  return url.origin === app.origin && isDemoPath(url);
}

function hostname(url: URL) {
  return url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "");
}

function checkUrl(url: URL, demo: boolean) {
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
    throw new CrawlError("Only HTTP and HTTPS website URLs without credentials are allowed.");
  }
  if (demo) {
    if (!isOwnDemoUrl(url)) throw new CrawlError("The demo crawl cannot leave /demo-site.");
  } else if (url.port) {
    throw new CrawlError("Only standard HTTP and HTTPS ports are allowed.");
  }
}

async function lookupWithTimeout(host: string, signal: AbortSignal) {
  const work = lookup(host, { all: true });
  return new Promise<Awaited<typeof work>>((resolve, reject) => {
    const onAbort = () => reject(new CrawlError("The request timed out."));
    if (signal.aborted) onAbort();
    else signal.addEventListener("abort", onAbort, { once: true });
    void work.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
  });
}

async function fetchOnce(url: URL, demo: boolean, signal: AbortSignal) {
  checkUrl(url, demo);
  const host = hostname(url);
  const family = isIP(host);
  const addresses = family ? [{ address: host, family }] : await lookupWithTimeout(host, signal);
  if (!addresses.length || (!demo && addresses.some(({ address }) => !isPublicAddress(address)))) {
    throw new CrawlError("Private, loopback, and reserved network addresses are not allowed.");
  }
  const pinned = addresses.find((address) => address.family === 4) ?? addresses[0];
  const request = url.protocol === "https:" ? requestHttps : requestHttp;
  return new Promise<{ html: string } | { redirect: string }>((resolve, reject) => {
    const req = request(url, {
      agent: false,
      signal,
      family: pinned.family,
      lookup: (_host, _options, callback) => callback(null, pinned.address, pinned.family),
      headers: { Accept: "text/html, application/xhtml+xml", "Accept-Encoding": "identity", "User-Agent": "DentalChatPilotBot/1.0" },
    }, (response) => {
      response.on("error", reject);
      const status = response.statusCode ?? 0;
      if ([301, 302, 303, 307, 308].includes(status) && response.headers.location) {
        resolve({ redirect: response.headers.location });
        response.destroy();
        return;
      }
      const fail = (message: string) => {
        reject(new CrawlError(message));
        response.destroy();
      };
      if (status < 200 || status >= 300) return fail(`Website returned HTTP ${status}.`);
      if (!/^(text\/html|application\/xhtml\+xml)(?:;|$)/i.test(response.headers["content-type"] ?? "") ||
        (response.headers["content-encoding"] && response.headers["content-encoding"] !== "identity")) {
        return fail("The website did not return uncompressed HTML.");
      }
      if (Number(response.headers["content-length"]) > MAX_BYTES) return fail("The HTML page is too large.");
      let bytes = 0;
      const buffers: Buffer[] = [];
      response.on("data", (chunk: Buffer) => {
        bytes += chunk.length;
        if (bytes > MAX_BYTES) fail("The HTML page is too large.");
        else buffers.push(chunk);
      });
      response.on("end", () => resolve({ html: Buffer.concat(buffers).toString("utf8") }));
    });
    req.on("error", reject);
    req.end();
  });
}

export async function fetchCrawlPage(start: URL, deadline: number, scope?: URL) {
  const demo = isOwnDemoUrl(scope ?? start);
  const signal = AbortSignal.timeout(Math.max(1, Math.min(4_500, deadline - Date.now())));
  let url = start;
  for (let hops = 0; hops < 4; hops++) {
    if (scope && url.origin !== scope.origin) throw new CrawlError("The redirect left the website origin.");
    if (!scope && hostname(url).replace(/^www\./, "") !== hostname(start).replace(/^www\./, "")) {
      throw new CrawlError("The homepage redirected to a different website.");
    }
    const response = await fetchOnce(url, demo, signal).catch((error) => {
      if (error instanceof CrawlError) throw error;
      throw new CrawlError(signal.aborted ? "The request timed out." : "The website could not be reached.");
    });
    if ("html" in response) return { ...response, url };
    try { url = new URL(response.redirect, url); }
    catch { throw new CrawlError("The website returned an invalid redirect."); }
    url.hash = "";
  }
  throw new CrawlError("The website had too many redirects.");
}
