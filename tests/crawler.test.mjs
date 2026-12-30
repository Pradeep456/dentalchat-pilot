import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";
import { fetchCrawlPage, isPublicAddress } from "@/lib/crawl-network";
import { chunkPage, chunkText, parseDentalHtml } from "@/lib/crawler";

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
  assert.deepEqual(result.blocks, [
    { text: "Meet the team!", level: 1 },
    { text: "Cleanings every day — call today.", level: 0 },
    { text: "New patients", level: 0 },
  ]);
  assert.deepEqual(result.links, ["https://dental.example/services"]);
  assert.equal(parseDentalHtml("<h2>Dental care</h2><script>ignored", url).page_title, "Dental care");
  assert.deepEqual(parseDentalHtml("", url), { page_title: "/about", hasTitle: false, blocks: [], links: [] });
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

function indexPage(html, path = "/services") {
  const url = new URL(path, "https://dental.example");
  return chunkPage(parseDentalHtml(html, url), url, [
    { id: "a", name: "Downtown", address: "120 Main Street" },
    { id: "b", name: "Westside", address: "45 West Park Avenue" },
  ]);
}

test("location inference favors explicit pages and leaves ambiguous blocks unscoped", () => {
  assert.equal(indexPage("<title>Contact</title><p>We're located at 120 Main Street.</p>").chunks[0].location_id, "a");
  assert.equal(indexPage("<title>Westside office</title><p>Visit Downtown or Westside.</p>").chunks[0].location_id, "b");
  assert.equal(indexPage("<p>Visit either office.</p>", "/locations/westside").chunks[0].location_id, "b");
  assert.equal(indexPage("<title>Locations</title><p>Downtown and Westside offices.</p>").chunks[0].location_id, null);
});

test("office sections stay separate from shared services, including nested headings and overlapping chunks", () => {
  const { chunks, truncated } = indexPage(`
    <title>Dental services</title><p>${"General dentistry. ".repeat(50)}</p>
    <p>Same-day appointments may be available at Downtown.</p>
    <h2>Westside</h2><h3>Special offers</h3><p>Saturday discounts.</p>
    <h2>Downtown</h2><h3>Special offers</h3><p>Monday discounts.</p>
    <h2>Preventive care</h2><p>We offer routine cleanings.</p>`);
  const content = (id) => chunks.filter(({ location_id }) => location_id === id).map((chunk) => chunk.content).join(" ");
  assert.equal(truncated, false);
  assert.match(content(null), /General dentistry.*routine cleanings/);
  assert.doesNotMatch(content(null), /Same-day|discounts|Westside|Downtown/);
  assert.equal(content("a"), "Same-day appointments may be available at Downtown. Downtown Special offers Monday discounts.");
  assert.equal(content("b"), "Westside Special offers Saturday discounts.");
});

test("office groups share one character budget per page", () => {
  const { chunks, truncated } = indexPage(`<p>${"x".repeat(15_999)}</p><p>Downtown extra information.</p>`);
  assert.equal(truncated, true);
  assert.ok(chunks.every(({ location_id }) => location_id === null));
});

test("closing an office section restores the parent scope even without another heading", () => {
  const { chunks } = indexPage(`
    <section><h2>Downtown</h2><p>Morning visits.</p>
      <article><h3>Westside</h3><p>Afternoon visits.</p></article>
      <p>Evening visits.</p>
    </section>
    <section><p>We offer cleanings.</p></section>`);
  assert.deepEqual(chunks, [
    { location_id: "a", content: "Downtown Morning visits. Evening visits." },
    { location_id: "b", content: "Westside Afternoon visits." },
    { location_id: null, content: "We offer cleanings." },
  ]);
});

test("section wrappers preserve list text and the surrounding office scope", () => {
  const { chunks } = indexPage(`
    <ul><li><article>We offer cleanings.</article></li>
      <li>Downtown<section>offers whitening.</section>Call ahead.</li></ul>
    <section><h2>Westside</h2><ul><li><article>Morning visits.</article></ul></section>
    <p>Bring ID.</p>`);
  assert.deepEqual(chunks, [
    { location_id: null, content: "We offer cleanings. Bring ID." },
    { location_id: "a", content: "Downtown offers whitening. Call ahead." },
    { location_id: "b", content: "Westside Morning visits." },
  ]);
});

test("explicit multi-office services override a single heading for just that paragraph", () => {
  const html = `<h2>Downtown</h2><p>Downtown and Westside offer cleanings.</p><p>Morning visits.</p>`;
  assert.deepEqual(indexPage(html).chunks, [
    { location_id: "a", content: "Downtown Morning visits." },
    { location_id: null, content: "Downtown and Westside offer cleanings." },
  ]);
  const url = new URL("https://dental.example/services");
  const locations = ["Downtown", "Westside", "Northside"].map((name) => ({ name, id: name, address: "" }));
  assert.deepEqual(chunkPage(parseDentalHtml(html, url), url, locations).chunks, [
    { location_id: "Downtown", content: "Downtown Downtown and Westside offer cleanings. Morning visits." },
    { location_id: "Westside", content: "Downtown and Westside offer cleanings." },
  ]);
});

test("comparing offices does not make them providers of the service", () => {
  const url = new URL("https://dental.example/services");
  const locations = ["Downtown", "Westside", "Northside"].map((name) => ({ name, id: name, address: "" }));
  const html = `<h2>Downtown</h2>
    <p>Unlike Westside and Northside, we offer sedation dentistry.</p>
    <p>Westside offers whitening, unlike Northside.</p>
    <p>Unlike Westside — Northside offers clear aligners.</p>`;
  assert.deepEqual(chunkPage(parseDentalHtml(html, url), url, locations).chunks, [
    { location_id: "Downtown", content: "Downtown Unlike Westside and Northside, we offer sedation dentistry." },
    { location_id: "Westside", content: "Westside offers whitening, unlike Northside." },
    { location_id: "Northside", content: "Unlike Westside — Northside offers clear aligners." },
  ]);
});

test("an en dash within a comparison range is not a clause separator", () => {
  const { chunks } = indexPage(`<h2>Downtown</h2>
    <p>Unlike our Monday–Friday office in Westside, we offer evening visits.</p>
    <p>Unlike Downtown – Westside offers whitening.</p>`);
  assert.deepEqual(chunks, [
    { location_id: "a", content: "Downtown Unlike our Monday–Friday office in Westside, we offer evening visits." },
    { location_id: "b", content: "Unlike Downtown – Westside offers whitening." },
  ]);
});

test("service names stay with their office restrictions, not the next shared service", () => {
  const { chunks } = indexPage(`
    <h2>Dental implants</h2><p>Available only at Downtown.</p><p>We offer consultations on Fridays.</p>
    <h2>Veneers</h2><p>Available only at Downtown.</p>
    <h2>Cleanings</h2><p>We offer preventive care.</p>`);
  assert.deepEqual(chunks, [
    { location_id: "a", content: "Dental implants Available only at Downtown. We offer consultations on Fridays. Veneers Available only at Downtown." },
    { location_id: null, content: "Cleanings We offer preventive care." },
  ]);
});

test("one office note does not take a service label away from the shared description", () => {
  const { chunks } = indexPage(`
    <h2>Dental implants</h2><p>Downtown has evening appointments only on Fridays.</p>
    <p>We offer this service at every office.</p><p>Call for details.</p>
    <h2>Veneers</h2><p>Exclusive to Westside.</p>`);
  assert.deepEqual(chunks, [
    { location_id: "a", content: "Dental implants Downtown has evening appointments only on Fridays." },
    { location_id: null, content: "Dental implants We offer this service at every office. Call for details." },
    { location_id: "b", content: "Veneers Exclusive to Westside." },
  ]);
});

test("only offices in an availability restriction govern follow-up details", () => {
  const { chunks } = indexPage(`
    <h2>Cleanings</h2><p>Downtown offers evening appointments only in summer.</p>
    <p>We offer this service at every office.</p>
    <h2>Dental implants</h2><p>Unlike Westside, we offer implants only at Downtown.</p>
    <p>Consultations on Fridays.</p>
    <h2>Veneers</h2><p>Westside only.</p><p>Consultations on Tuesdays.</p>`);
  assert.deepEqual(chunks, [
    { location_id: "a", content: "Cleanings Downtown offers evening appointments only in summer. Dental implants Unlike Westside, we offer implants only at Downtown. Consultations on Fridays." },
    { location_id: null, content: "Cleanings We offer this service at every office." },
    { location_id: "b", content: "Veneers Westside only. Consultations on Tuesdays." },
  ]);
});

test("restrictions preserve lists and punctuation in registered office names on either side of 'only'", () => {
  const url = new URL("https://dental.example/services");
  const offices = ["Downtown", "Westside", "Northside", "St. Paul"].map((name) => ({ id: name, name, address: "" }));
  for (const [description, expected] of [
    ["Offered only at Downtown, Westside and Northside.", ["Downtown", "Westside", "Northside"]],
    ["Offered only at our St. Paul office.", ["St. Paul"]],
    ["Downtown and Westside only.", ["Downtown", "Westside"]],
    ["Downtown office only.", ["Downtown"]],
  ]) {
    const html = `<h2>Implants</h2><p>${description}</p><p>Friday visits.</p>`;
    const { chunks } = chunkPage(parseDentalHtml(html, url), url, offices);
    assert.deepEqual(chunks.filter((c) => c.content.includes("Friday")).map((c) => c.location_id), expected, description);
  }
});

test("address restrictions accept semicolon lists and optional terminal abbreviation dots", () => {
  const url = new URL("https://dental.example/services");
  const offices = ["120 Main St", "45 West Park Ave", "78 Elm Rd"].map((address) => ({ id: address, name: "", address }));
  for (const [description, expected] of [
    ["Available only at 120 Main St; 45 West Park Ave.", ["120 Main St", "45 West Park Ave"]],
    ["Only at 120 Main St; 45 West Park Ave! Call today.", ["120 Main St", "45 West Park Ave"]],
    ["Only at 120 Main St.; 45 West Park Ave. Call us.", ["120 Main St", "45 West Park Ave"]],
    ["120 Main St.; 45 West Park Ave. only.", ["120 Main St", "45 West Park Ave"]],
    ["120 Main St. only.", ["120 Main St"]],
    ["Only at 120 Main St. 78 Elm Rd can refer you.", ["120 Main St"]],
  ]) {
    const html = `<h2>Implants</h2><p>${description}</p><p>Friday visits.</p>`;
    const { chunks } = chunkPage(parseDentalHtml(html, url), url, offices);
    assert.deepEqual(chunks, expected.map((location_id) => ({
      location_id, content: `Implants ${description} Friday visits.`,
    })));
  }
});

test("punctuation within an office address does not interrupt a restriction", () => {
  const url = new URL("https://dental.example/services");
  const offices = [
    { id: "a", name: "Downtown", address: "120 Main St., Suite 200" },
    { id: "b", name: "Westside", address: "45 West Ave Suite 300" },
  ];
  for (const [description, location_id] of [
    ["Only at 120 Main St. Suite 200.", "a"],
    ["120 Main St Suite 200 only.", "a"],
    ["Only at 45 West Ave., Suite 300.", "b"],
  ]) {
    const html = `<h2>Implants</h2><p>${description}</p><p>Friday visits.</p>`;
    assert.deepEqual(chunkPage(parseDentalHtml(html, url), url, offices).chunks, [
      { location_id, content: `Implants ${description} Friday visits.` },
    ]);
  }
});

test("a referral in another sentence does not widen an office restriction", () => {
  const url = new URL("https://dental.example/services");
  const offices = ["Downtown", "Westside", "Westside Dental Inc.", "St. Paul"].map((name) => ({ id: name, name, address: "" }));
  for (const [description, expected] of [
    ["Only at Downtown. Westside can refer you.", "Downtown"],
    ["Only at Downtown; Westside can refer you.", "Downtown"],
    ["Only at Downtown; Westside Dental Inc. can refer you.", "Downtown"],
    ["Only at Downtown. westside dental inc. can refer you.", "Downtown"],
    ["Only at Downtown — Westside Dental Inc. can refer you.", "Downtown"],
    ["Only at St. Paul. Westside can refer you.", "St. Paul"],
    ["Call Westside. Downtown only.", "Downtown"],
  ]) {
    const html = `<h2>Implants</h2><p>${description}</p><p>Friday visits.</p>`;
    assert.deepEqual(chunkPage(parseDentalHtml(html, url), url, offices).chunks, [
      { location_id: expected, content: `Implants ${description} Friday visits.` },
    ]);
  }
});

test("an office name contained in a longer restricted name must be listed separately", () => {
  const url = new URL("https://dental.example/services");
  const offices = ["North", "Hills", "North Hills"].map((name) => ({ id: name, name, address: "" }));
  for (const [description, expected] of [
    ["North Hills only.", ["North Hills"]],
    ["Only at North Hills.", ["North Hills"]],
    ["Only at North Hills and North.", ["North", "North Hills"]],
  ]) {
    const html = `<h2>Implants</h2><p>${description}</p><p>Friday visits.</p>`;
    const { chunks } = chunkPage(parseDentalHtml(html, url), url, offices);
    assert.deepEqual(chunks, expected.map((location_id) => ({
      location_id, content: `Implants ${description} Friday visits.`,
    })));
  }
});

test("a fallback page title from the first heading does not claim the next office's details", () => {
  const { chunks } = indexPage("<h2>Downtown</h2><p>Morning visits.</p><h2>Westside</h2><p>Evening visits.</p>");
  assert.deepEqual(chunks, [
    { location_id: "a", content: "Downtown Morning visits." },
    { location_id: "b", content: "Westside Evening visits." },
  ]);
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
