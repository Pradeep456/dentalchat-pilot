import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";
import { fetchCrawlPage, isPublicAddress } from "@/lib/crawl-network";
import { chunkText, inferPageLocation, parseDentalHtml } from "@/lib/crawler";

test("parser extracts usable text and only same-origin page links", () => {
  const url = new URL("https://dental.example/about");
  const result = parseDentalHtml(`
    <title>Care &amp; Comfort</title><h1>Meet the team!</h1>
    <!-- <p>comment</p> -->
    <script>const markup = '<p>hidden script</p>';</script><style>.x {color: red;}</style>
    <noscript><a href="/ignored"><p>hidden fallback</p></a></noscript>
    <svg><svg><text>hidden icon</text></svg></svg>
    <p>Cleanings <strong>every day</strong> &mdash; call <em>today</em>.</p>
    <ul><li>New patients</li></ul><nav><li><a data-info=" href='/wrong' >" href="/services?ref=home#start">Navigation</a></li></nav>
    <a href="//other.example/services">other site</a><a href="/form.pdf">PDF</a><a href="#contact">in-page</a>
  `, url);
  assert.equal(result.page_title, "Care & Comfort");
  assert.equal(result.text, "Meet the team!\nCleanings every day — call today.\nNew patients");
  assert.deepEqual(result.links, ["https://dental.example/services"]);
  assert.equal(parseDentalHtml("<h2>Dental care</h2><script>ignored", url).page_title, "Dental care");
  assert.deepEqual(parseDentalHtml("", url), { page_title: "/about", text: "", links: [] });
});

test("chunking keeps typical chunks in bounds, overlaps, and handles empty or unbroken text", () => {
  const text = Array.from({ length: 470 }, (_, i) => `dental${i}`).join(" ");
  const chunks = chunkText(text);
  assert.equal(chunks[0].startsWith("dental0"), true);
  assert.equal(chunks.at(-1).endsWith("dental469"), true);
  for (let i = 0; i < chunks.length - 1; i++) {
    assert.ok(chunks[i].length >= 600 && chunks[i].length <= 900);
    assert.ok(chunks[i].includes(chunks[i + 1].slice(0, 75)));
  }
  assert.deepEqual(chunkText(" \n "), []);
  assert.deepEqual(chunkText("x".repeat(900)).map((chunk) => chunk.length), [820, 180]);
});

test("location inference favors explicit pages and leaves ambiguous pages unscoped", () => {
  const locations = [
    { id: "a", name: "Downtown", address: "120 Main Street" },
    { id: "b", name: "Westside", address: "45 West Park Avenue" },
  ];
  assert.equal(inferPageLocation({ page_title: "Contact", text: "We're located at 120 Main Street." }, new URL("https://dental.example/contact"), locations), "a");
  assert.equal(inferPageLocation({ page_title: "Westside office", text: "Visit Downtown or Westside." }, new URL("https://dental.example/office"), locations), "b");
  assert.equal(inferPageLocation({ page_title: "Locations", text: "Downtown and Westside offices." }, new URL("https://dental.example/locations"), locations), null);
});

test("non-public addresses, unusual port numbers, and local paths outside the demo are rejected", async () => {
  for (const blocked of ["127.0.0.1", "10.0.0.1", "100.64.0.1", "169.254.169.254", "192.168.0.1", "240.0.0.1",
    "::1", "::ffff:127.0.0.1", "fe80::1", "fd00::1", "2001:db8::1", "192.0.2.8"]) {
    assert.equal(isPublicAddress(blocked), false, blocked);
  }
  assert.equal(isPublicAddress("8.8.8.8"), true);
  assert.equal(isPublicAddress("2606:4700::1"), true);
  const deadline = Date.now() + 1_000;
  await assert.rejects(fetchCrawlPage(new URL("http://127.0.0.1/"), deadline), /Private, loopback/);
  await assert.rejects(fetchCrawlPage(new URL("http://127.0.0.1:45223/demo-site"), deadline), /standard HTTP/);
});

test("crawler accepts HTML up to 3 MB and rejects oversized declared or streamed bodies", async (t) => {
  const page = Buffer.alloc(3_000_000, "x");
  const server = createServer((request, response) => {
    response.setHeader("Content-Type", "text/html");
    switch (request.url) {
      case "/demo-site/empty":
        response.end();
        break;
      case "/demo-site/oversized-length":
        response.setHeader("Content-Length", page.length + 1);
        response.end();
        break;
      case "/demo-site/oversized-stream":
        response.write(page);
        response.end("x");
        break;
      default:
        response.setHeader("Content-Length", page.length);
        response.end(page);
    }
  });
  server.listen(0, "127.0.0.1");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, "listening");
  const origin = `http://127.0.0.1:${server.address().port}`;
  const previousOrigin = process.env.NEXT_PUBLIC_APP_URL;
  process.env.NEXT_PUBLIC_APP_URL = origin;
  t.after(() => {
    if (previousOrigin === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
    else process.env.NEXT_PUBLIC_APP_URL = previousOrigin;
  });
  const get = (path) => fetchCrawlPage(new URL(path, origin), Date.now() + 4_500);
  assert.equal(Buffer.byteLength((await get("/demo-site")).html), page.length);
  assert.equal((await get("/demo-site/empty")).html, "");
  await assert.rejects(get("/demo-site/oversized-length"), /HTML page is too large/);
  await assert.rejects(get("/demo-site/oversized-stream"), /HTML page is too large/);
});
