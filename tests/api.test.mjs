import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { POST as signup } from "@/app/api/auth/signup/route";
import { POST as login } from "@/app/api/auth/login/route";
import { POST as logout } from "@/app/api/auth/logout/route";
import { GET as me } from "@/app/api/auth/me/route";
import { GET as practiceSettings, PATCH as updatePractice } from "@/app/api/practice/route";
import { GET as listLocations, POST as addLocation } from "@/app/api/locations/route";
import { DELETE as removeLocation, PATCH as editLocation } from "@/app/api/locations/[id]/route";
import { GET as indexedPages, POST as crawl } from "@/app/api/crawl/route";
import { POST as chat, OPTIONS as chatOptions } from "@/app/api/chat/route";
import { GET as listKnowledge, POST as addKnowledge } from "@/app/api/knowledge/route";
import { DELETE as removeKnowledge } from "@/app/api/knowledge/[docId]/route";
import { GET as cachedOffices, POST as extractOffices } from "@/app/api/locations/extract/route";
import { GET as listLeads, POST as addLead } from "@/app/api/leads/route";
import { POST as requestDemo } from "@/app/api/practice-demo-requests/route";
import { GET as conversations } from "@/app/api/conversations/route";
import { GET as widget } from "@/app/api/widget/[practiceId]/config/route";
import { DEMO_LOGIN_EMAIL, DEMO_LOGIN_PASSWORD, DEMO_PRACTICE_ID, DEMO_WIDGET_ID } from "@/lib/demo";
import { replaceDocumentChunks } from "@/lib/db";
import { cookieJar } from "./cookies.mjs";

const originalDirectory = process.cwd();
let directory;
const requestOrigin = "http://localhost:3000";

before(async () => {
  for (const key of ["VERCEL", "NEXT_PUBLIC_APP_URL", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "AI_PROVIDER", "GEMINI_API_KEY", "OPENAI_API_KEY", "RESEND_API_KEY"]) {
    delete process.env[key];
  }
  directory = await mkdtemp(join(tmpdir(), "dentalchat-api-"));
  process.chdir(directory);
});

after(async () => {
  process.chdir(originalDirectory);
  if (directory) await rm(directory, { recursive: true, force: true });
});

async function call(handler, method, body, { params = {}, origin } = {}) {
  const headers = {};
  if (origin) headers.Origin = origin;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const response = await handler(new Request(requestOrigin, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body),
  }), { params: Promise.resolve(params) });
  return { response, data: response.status === 204 ? null : await response.json() };
}

function post(handler, body, options) {
  return call(handler, "POST", body, options);
}

function textPdf() {
  const stream = "BT /F1 12 Tf 72 720 Td (Payment plans are available.) Tj ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((body, index) => {
    const offset = pdf.length;
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`;
    return offset;
  });
  const end = pdf.length;
  return pdf + `xref\n0 6\n0000000000 65535 f \n${offsets.map((offset) =>
    `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${end}\n%%EOF\n`;
}

test("knowledge notes and file uploads are indexed, survive replacement, and are tenant scoped", async () => {
  cookieJar.clear();
  assert.equal((await call(listKnowledge, "GET")).response.status, 401);
  const owner = { email: "knowledge@example.test", password: "Good Example password", practiceName: "Knowledge Dental",
    notificationEmail: "inbox@example.test" };
  const signedUp = await post(signup, owner);
  assert.equal(signedUp.response.status, 201);
  const practiceId = signedUp.data.practice.id;
  assert.deepEqual((await call(listKnowledge, "GET")).data, { documents: [] });
  assert.equal((await post(addKnowledge, { title: "Empty", content: "" })).response.status, 400);
  assert.equal((await post(addKnowledge, { title: "Wrong office", content: "Not stored", locationId: "00000000-0000-4000-8000-000000000001" })).response.status, 404);
  const locationId = (await post(addLocation, { name: "Main Office", address: "5 Main Street" })).data.location.id;
  const note = await post(addKnowledge, { title: "Insurance FAQ", content: "We accept Delta Dental insurance.", locationId });
  assert.equal(note.response.status, 201);
  const upload = async (name, content) => {
    const form = new FormData();
    form.append("file", new File([content], name));
    const response = await addKnowledge(new Request(requestOrigin, { method: "POST", body: form }));
    return { status: response.status, data: await response.json() };
  };
  const text = await upload("policies.txt", "We offer sedation dentistry.");
  assert.equal(text.status, 201);
  assert.equal((await upload("faq.md", "# FAQ\nWe offer night guards.")).status, 201);
  assert.equal((await upload("financing.pdf", textPdf())).status, 201);
  assert.equal((await upload("unknown.pdf", "Not a PDF")).status, 422);
  assert.equal((await upload("empty.txt", " \n")).status, 422);
  assert.equal((await upload("office.html", "Not supported")).status, 415);
  assert.equal((await upload("oversize.txt", new Uint8Array(5_000_001))).status, 413);
  const documents = (await call(listKnowledge, "GET")).data.documents;
  assert.equal(documents.length, 4);
  assert.ok(documents.every(({ chunksStored }) => chunksStored === 1));
  await replaceDocumentChunks(practiceId, [{
    source_url: "https://dental.example/services", page_title: "Services", content: "We offer dental cleanings.",
    location_id: null, embedding: [], embedding_model: "unused",
  }]);
  await replaceDocumentChunks(practiceId, []);
  assert.deepEqual((await call(listKnowledge, "GET")).data.documents, documents);
  assert.deepEqual((await call(indexedPages, "GET")).data.pages, []);
  const visitorChat = (message, fields = {}) => post(chat, { practiceId, message, visitorId: "kb-visitor", ...fields });
  assert.match((await visitorChat("Do you offer sedation dentistry?")).data.reply, /We offer sedation dentistry/);
  assert.match((await visitorChat("Do you accept Delta Dental insurance?", { locationId })).data.reply, /We accept Delta Dental insurance/);
  const params = { docId: text.data.document.docId };
  await post(logout);
  await post(signup, { ...owner, email: "other-knowledge@example.test" });
  assert.equal((await call(removeKnowledge, "DELETE", undefined, { params })).response.status, 404);
  await post(logout);
  await post(login, owner);
  assert.equal((await call(removeKnowledge, "DELETE", undefined, { params })).response.status, 204);
  assert.equal((await call(removeKnowledge, "DELETE", undefined, { params })).response.status, 404);
  assert.doesNotMatch((await visitorChat("Do you offer sedation dentistry?")).data.reply, /We offer sedation dentistry/);
});

test("office detection caches crawl suggestions, invalidates them on recrawl, and never substitutes results on provider errors", async (t) => {
  cookieJar.clear();
  assert.equal((await post(extractOffices)).response.status, 401);
  assert.equal((await call(cachedOffices, "GET")).response.status, 401);
  const signedUp = await post(signup, {
    email: "detect@example.test", password: "Good Example password", practiceName: "Detect Dental",
    notificationEmail: "inbox@example.test",
  });
  assert.equal(signedUp.response.status, 201);
  const { practice } = signedUp.data;
  await post(addKnowledge, { title: "Other office", content: "55 South Street. 818-555-0100." });
  const miss = { locations: [], cached: false };
  const getCache = async () => (await call(cachedOffices, "GET")).data;
  assert.deepEqual((await post(extractOffices)).data, miss);
  const chunks = [{
    source_url: "https://dental.example/downtown", page_title: "Downtown | Detect Dental",
    content: "Downtown office. 34 Elm Avenue, Suite 2. (818) 555-0123. Monday–Tuesday 8 AM–5 PM. 9 AM–1 PM Saturday. America/Los_Angeles.",
    location_id: null, embedding: [], embedding_model: "unused",
  }];
  await replaceDocumentChunks(practice.id, chunks, "2026-01-01T00:00:00.000Z");
  const expected = { name: "Downtown", address: "34 Elm Avenue, Suite 2", phone: "(818) 555-0123", timezone: "America/Los_Angeles",
    hours: { mon: [{ open: "08:00", close: "17:00" }], tue: [{ open: "08:00", close: "17:00" }], sat: [{ open: "09:00", close: "13:00" }] } };
  assert.deepEqual((await post(extractOffices)).data, { locations: [expected], cached: false });
  assert.deepEqual((await call(listLocations, "GET")).data, { locations: [] });
  assert.equal((await post(extractOffices, undefined, { origin: "https://other.example" })).response.status, 403);

  for (const [index, provider] of ["GEMINI", "OPENAI"].entries()) {
    const key = `${provider}_API_KEY`;
    process.env[key] = "test-key";
    await replaceDocumentChunks(practice.id, chunks, `2026-01-02T00:00:0${index}.000Z`);
    let outcome = "error";
    try {
      const request = t.mock.method(globalThis, "fetch", async (url, options) => {
        const input = JSON.stringify(JSON.parse(options.body));
        assert.match(input, /34 Elm Avenue/);
        assert.doesNotMatch(input, /55 South Street/);
        if (outcome === "error") return new Response(null, { status: 429 });
        const text = JSON.stringify(outcome === "invalid" ? {} :
          { locations: outcome === "empty" ? [] : [expected, expected, { name: "Missing address" }] });
        return Response.json(provider === "GEMINI"
          ? { candidates: [{ content: { parts: [{ text }] } }] }
          : { choices: [{ message: { content: text } }] });
      });
      assert.deepEqual(await getCache(), miss);
      assert.equal(request.mock.callCount(), 0);
      assert.equal((await post(extractOffices)).response.status, 502);
      assert.deepEqual(await getCache(), miss);
      outcome = "invalid";
      assert.equal((await post(extractOffices)).response.status, 502);
      assert.deepEqual(await getCache(), miss);
      outcome = "success";
      assert.deepEqual((await post(extractOffices)).data, { locations: [expected], cached: false });
      assert.deepEqual((await post(extractOffices)).data, { locations: [expected], cached: true });
      assert.deepEqual(await getCache(), { locations: [expected], cached: true });
      assert.equal(request.mock.callCount(), 3);

      await replaceDocumentChunks(practice.id, chunks, `2026-01-03T00:00:0${index}.000Z`);
      assert.deepEqual(await getCache(), miss);
      outcome = "empty";
      assert.deepEqual((await post(extractOffices)).data, miss);
      assert.deepEqual((await post(extractOffices)).data, { locations: [], cached: true });
      assert.deepEqual(await getCache(), { locations: [], cached: true });
      assert.equal(request.mock.callCount(), 4);
      request.mock.restore();
    } finally {
      delete process.env[key];
    }
  }
});

test("practice and office APIs enforce authentication and public config omits notification addresses", async () => {
  cookieJar.clear();
  assert.equal((await call(me, "GET")).response.status, 401);
  const signupInput = {
    email: "owner@example.test", password: "Good Example password", practiceName: "Example Dental",
    notificationEmail: "inbox@example.test", websiteUrl: "https://dental.example",
  };
  assert.equal((await post(signup, { ...signupInput, websiteUrl: "file:///unavailable" })).response.status, 400);
  const created = await post(signup, signupInput);
  assert.equal(created.response.status, 201);
  const practiceId = created.data.practice.id;
  assert.equal(created.data.practice.website_url, "https://dental.example/");
  assert.equal(created.data.practice.notification_email, "inbox@example.test");
  assert.equal(cookieJar.get("dentalchat-session")?.httpOnly, true);
  assert.equal((await call(practiceSettings, "GET")).data.practice.id, practiceId);
  assert.equal((await call(updatePractice, "PATCH", { brand_color: "red" })).response.status, 400);
  assert.equal((await call(updatePractice, "PATCH", { name: "Changed" }, { origin: "https://not-our-site.test" })).response.status, 403);
  const updated = await call(updatePractice, "PATCH", { widget_title: "Dental desk", welcome_message: "Welcome", brand_color: "#123456" });
  assert.equal(updated.data.practice.widget_title, "Dental desk");
  const first = (await post(addLocation, {
    name: "North", address: "100 Main Street", phone: "+1 (312) 555-0123",
    notification_email: "north@example.test", hours: {}, timezone: "America/Chicago", is_default: true,
  })).data.location;
  assert.equal((await post(addLocation, { name: "Bad", address: "1 Street", timezone: "Bad/Zone" })).response.status, 400);
  const second = (await post(addLocation, {
    name: "South", address: "200 Main Street", is_default: true,
  })).data.location;
  assert.deepEqual((await call(listLocations, "GET")).data.locations.map(({ is_default }) => is_default), [false, true]);
  const patch = await call(editLocation, "PATCH", { address: "101 Main Street" }, { params: { id: first.id } });
  assert.equal(patch.data.location.notification_email, "north@example.test");
  const config = await call(widget, "GET", undefined, { params: { practiceId }, origin: "https://dental.example" });
  assert.equal(config.response.headers.get("access-control-allow-origin"), "*");
  assert.equal(config.data.widget_title, "Dental desk");
  assert.equal(config.data.locations[0].address, "101 Main Street");
  assert.equal(config.data.locations[0].officeStatus.isOpen, false);
  assert.doesNotMatch(JSON.stringify(config.data), /inbox@example|north@example|owner_id/);
  assert.equal((await call(removeLocation, "DELETE", undefined, { params: { id: second.id } })).response.status, 204);
  assert.deepEqual((await call(me, "GET")).data.stats, { leads: 0, conversations: 0, chunks: 0 });
  assert.deepEqual((await call(indexedPages, "GET")).data.pages, []);
  await post(logout);
  assert.equal((await call(me, "GET")).response.status, 401);
  assert.equal((await call(indexedPages, "GET")).response.status, 401);
  assert.equal((await post(login, { email: signupInput.email, password: "wrong password" })).response.status, 401);
  assert.equal((await post(login, signupInput)).data.practice.id, practiceId);
});

test("locations can add, update and clear public booking links", async () => {
  cookieJar.clear();
  const { data: { practice } } = await post(signup, {
    email: "booking@example.test", password: "Good Example password", practiceName: "Booking Dental",
    notificationEmail: "owner@example.test",
  });
  const details = { name: "East", address: "1 Main Street" };
  assert.equal((await post(addLocation, { ...details, bookingUrl: "javascript:alert(1)" })).response.status, 400);
  const link = "https://booking.example/office?clinic=east#/new-patient";
  const addition = await post(addLocation, { ...details, bookingUrl: link });
  assert.equal(addition.response.status, 201);
  const params = { id: addition.data.location.id };
  assert.equal(addition.data.location.bookingUrl, link);
  const patch = (body) => call(editLocation, "PATCH", body, { params });
  assert.equal((await patch({ address: "2 Main Street" })).data.location.bookingUrl, link);
  assert.equal((await patch({ bookingUrl: "https://person:password@booking.example" })).response.status, 400);
  const config = async () => (await call(widget, "GET", undefined, { params: { practiceId: practice.id } })).data.locations[0];
  assert.equal((await config()).bookingUrl, link);
  const updated = "http://booking.example/east";
  assert.equal((await patch({ bookingUrl: updated })).data.location.bookingUrl, updated);
  assert.equal((await config()).bookingUrl, updated);
  assert.equal((await patch({ bookingUrl: "" })).response.status, 200);
  assert.equal((await config()).bookingUrl, undefined);
  assert.equal((await call(listLocations, "GET")).data.locations[0].bookingUrl, undefined);
});

test("crawl, chat, and lead APIs work end to end with location scope, closed hours, fallbacks, and routing", async (t) => {
  cookieJar.clear();
  const fetched = [];
  const sites = {
    "/demo-site": '<title>Example Dental</title><p>Welcome to our dental offices.</p><nav><a href="/demo-site/archive">Archive</a><a href="/demo-site/services">Services</a><a href="/demo-site/locations/westside">Westside</a><a href="/private">Not crawlable</a><a href="/demo-site/redirect">Bad redirect</a></nav>',
    "/demo-site/archive": "<h2>Dental implants</h2><p>We offer these only at Eastside.</p><p>We offer consultations on Fridays.</p><h2>Other services</h2><p>We offer fillings.</p>",
    "/demo-site/services": "<title>Dental services</title><p>We offer dental cleanings and crowns.</p><p>Eastside offers orthodontic consultations.</p>",
    "/demo-site/locations/westside": "<title>Westside office</title><p>The Westside office offers Saturday appointments.</p>",
  };
  const server = createServer((req, res) => {
    fetched.push(req.url);
    if (req.url === "/demo-site/redirect") {
      res.writeHead(302, { Location: "/private" }).end();
    } else {
      res.writeHead(sites[req.url] ? 200 : 404, { "Content-Type": "text/html" }).end(sites[req.url] ?? "Not found");
    }
  });
  t.after(() => server.close());
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const appOrigin = `http://127.0.0.1:${server.address().port}`;
  process.env.NEXT_PUBLIC_APP_URL = appOrigin;
  t.after(() => { delete process.env.NEXT_PUBLIC_APP_URL; });
  const { data } = await post(signup, {
    email: "crawl@example.test", password: "Good Example password", practiceName: "Crawl Dental",
    notificationEmail: "practice@example.test", websiteUrl: appOrigin + "/demo-site",
  });
  const practiceId = data.practice.id;
  const west = (await post(addLocation, {
    name: "Westside Office", address: "45 West Park Avenue", notification_email: "west@example.test",
  })).data.location;
  const weekday = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"][(new Date().getUTCDay() + 3) % 7];
  const east = (await post(addLocation, {
    name: "Eastside", address: "20 Main Street", is_default: true,
    hours: { [weekday]: [{ open: "08:00", close: "17:00" }] },
  })).data.location;
  const recrawl = await post(crawl);
  assert.equal(recrawl.response.status, 200);
  assert.equal(recrawl.data.pagesCrawled, 4);
  assert.equal(recrawl.data.chunksStored, 6);
  const index = (await call(indexedPages, "GET")).data;
  assert.equal(index.chunksStored, 6);
  assert.ok(index.lastCrawledAt);
  assert.ok(index.pages.some(({ page_title, source_url }) => page_title === "Dental services" && source_url.endsWith("/services")));
  assert.ok(recrawl.data.sampleTitles.includes("Dental services"));
  assert.match(recrawl.data.warnings.join(" "), /cannot leave \/demo-site/);
  assert.equal(fetched[1], "/demo-site/services");
  assert.equal(fetched.includes("/private"), false);
  const preflight = chatOptions();
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), "*");
  const answer = (message, fields = {}) => post(chat, { practiceId, message, visitorId: "visitor-a", ...fields },
    { origin: "https://dental.example" });
  const generic = await answer("Do you offer dental cleanings?");
  assert.equal(generic.response.headers.get("access-control-allow-origin"), "*");
  assert.match(generic.data.reply, /We offer dental cleanings and crowns/);
  assert.equal(generic.data.detectedIntent, "general");
  assert.equal(generic.data.needsLocationSelection, false);
  assert.equal(generic.data.officeStatus.isOpen, false);
  assert.match(generic.data.reply, /currently closed[\s\S]*8:00 AM/);
  assert.equal(generic.data.suggestLeadCapture, true);
  assert.equal(generic.data.sources[0].url, appOrigin + "/demo-site/services");
  const shared = await answer("Do you offer dental cleanings?", { locationId: west.id });
  assert.match(shared.data.reply, /We offer dental cleanings and crowns/);
  const westConsult = await answer("Do you offer orthodontic consultations?", { locationId: west.id });
  assert.deepEqual(westConsult.data.sources, []);
  const eastConsult = await answer("Do you offer orthodontic consultations?", { locationId: east.id });
  assert.match(eastConsult.data.reply, /Eastside offers orthodontic consultations/);
  const westImplants = await answer("Do you offer dental implants?", { locationId: west.id });
  assert.deepEqual(westImplants.data.sources, []);
  const eastImplants = await answer("Do you offer dental implants?", { locationId: east.id });
  assert.match(eastImplants.data.reply, /Dental implants We offer these only at Eastside/);
  const booking = await answer("Can I book an appointment?", { conversationId: generic.data.conversationId });
  assert.equal(booking.data.needsLocationSelection, true);
  assert.equal(booking.data.detectedIntent, "appointment");
  assert.equal(booking.data.locations.length, 2);
  assert.equal(booking.data.suggestLeadCapture, true);
  const westside = await answer("Does Westside offer Saturday appointments?", { conversationId: booking.data.conversationId });
  assert.equal(westside.data.selectedLocationId, west.id);
  assert.match(westside.data.reply, /Westside office offers Saturday/);
  const badVisitor = await answer("Hello", { conversationId: booking.data.conversationId, visitorId: "different-visitor" });
  assert.equal(badVisitor.response.status, 404);
  const irrelevant = await answer("Do you offer Saturday appointments?", { locationId: east.id });
  assert.match(irrelevant.data.reply, /couldn’t find an answer/);
  assert.equal(irrelevant.data.sources.length, 0);
  assert.equal((await answer("Do you accept my insurance?")).data.detectedIntent, "insurance");
  assert.equal((await answer("Are you accepting new patients?")).data.detectedIntent, "new_patient");
  const hours = await answer("What are your office hours?", { locationId: east.id });
  assert.match(hours.data.reply, /currently closed[\s\S]*8:00 AM/);

  const lead = { practiceId, name: "Sample Visitor", phone: "312-555-0110", email: "visitor@example.test", intent: "appointment", message: "A Saturday appointment please." };
  assert.equal((await post(addLead, { ...lead, email: "invalid" })).response.status, 400);
  assert.equal((await post(addLead, { ...lead, practiceId: DEMO_PRACTICE_ID, locationId: west.id })).response.status, 404);
  const westLead = await post(addLead, { ...lead, conversationId: westside.data.conversationId });
  assert.equal(westLead.response.status, 201);
  assert.equal(westLead.data.lead.email_sent_to, "west@example.test");
  assert.equal(westLead.data.lead.email_sent, false);
  assert.equal(westLead.data.lead.delivery_status, "simulated");
  const eastLead = await post(addLead, { ...lead, locationId: east.id, intent: "general" });
  assert.equal(eastLead.data.lead.intent, "general");
  assert.equal(eastLead.data.lead.email_sent_to, "practice@example.test");
  const savedLeads = await call(listLeads, "GET");
  assert.deepEqual(new Set(savedLeads.data.leads.map(({ location_name }) => location_name)), new Set(["Eastside", "Westside Office"]));
  const savedTurns = (await call(conversations, "GET")).data.conversations.find(({ id }) => id === generic.data.conversationId);
  assert.equal(savedTurns.messages.length, 6);
  assert.equal(savedTurns.location_name, "Westside Office");
  assert.equal(savedTurns.detected_intent, "appointment");
  assert.equal("visitor_id" in savedTurns, false);
  await call(updatePractice, "PATCH", { website_url: "http://127.0.0.1" });
  assert.equal((await post(crawl)).response.status, 422);
  assert.equal((await call(me, "GET")).data.stats.chunks, 6);
});

test("public demo alias resolves to the seeded dashboard, site widget, and chat", async () => {
  cookieJar.clear();
  const demoCredentials = { email: DEMO_LOGIN_EMAIL, password: DEMO_LOGIN_PASSWORD };
  assert.equal((await post(login, { ...demoCredentials, password: "other password" })).response.status, 401);
  assert.equal((await post(login, demoCredentials)).data.practice.id, DEMO_PRACTICE_ID);
  assert.equal((await call(me, "GET")).data.locations.length, 2);
  const config = await call(widget, "GET", undefined, { params: { practiceId: DEMO_WIDGET_ID } });
  assert.equal(config.data.practiceName, "BrightSmile Dental Group");
  assert.equal(config.data.sampleOnly, undefined);
  const reply = await post(chat, { practiceId: DEMO_WIDGET_ID, message: "Do you offer dental implants?" });
  assert.match(reply.data.reply, /offer dental implants/);
  assert.ok(reply.data.conversationId);
  assert.equal((await call(indexedPages, "GET")).data.pages.length, 8);
});

test("signed-out demo requests validate business details and stay out of practice inboxes", async () => {
  cookieJar.clear();
  const readData = async () => JSON.parse(await readFile(join(directory, ".data/dentalchat-store.json"), "utf8"));
  const input = { practiceName: "  Oak  Dental ", workEmail: " Office@Oak.Example " };
  assert.equal((await post(chat, { practiceId: DEMO_WIDGET_ID, message: "Are you open on Saturdays?" })).response.status, 200);
  const before = await readData();
  assert.equal((await post(requestDemo, input, { origin: "https://other.example" })).response.status, 403);
  for (const invalid of [
    { practiceName: " " }, { practiceName: "x".repeat(121) }, { workEmail: "a@invalid" }, { workEmail: null },
    { practiceId: DEMO_WIDGET_ID }, { message: "sample patient question" },
  ]) {
    assert.equal((await post(requestDemo, { ...input, ...invalid })).response.status, 400);
  }
  assert.deepEqual(await readData(), before);
  const result = await post(requestDemo, input, { origin: requestOrigin });
  assert.equal(result.response.status, 200);
  assert.equal(result.response.headers.get("access-control-allow-origin"), null);
  assert.equal(result.response.headers.get("cache-control"), "no-store");
  assert.deepEqual(result.data, { received: true });
  const retry = await post(requestDemo, { practiceName: "oak dental", workEmail: "office@oak.example" });
  assert.deepEqual(retry.data, result.data);
  const { practiceDemoRequests, ...rest } = await readData();
  assert.deepEqual(rest, before);
  assert.equal(practiceDemoRequests.length, 1);
  assert.equal(practiceDemoRequests[0].practice_name, "Oak Dental");
  assert.equal(practiceDemoRequests[0].work_email, "office@oak.example");
  assert.ok(Date.parse(practiceDemoRequests[0].created_at));
});

test("hosted demo requests only write to the sales table and do not mask database failures", async (t) => {
  const settings = {
    VERCEL: "1", NEXT_PUBLIC_SUPABASE_URL: "https://db.example.test",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "test", SUPABASE_SERVICE_ROLE_KEY: "test",
    GEMINI_API_KEY: "test", RESEND_API_KEY: "test",
  };
  Object.assign(process.env, settings);
  t.after(() => { for (const key of Object.keys(settings)) delete process.env[key]; });
  let code = "";
  const remote = t.mock.method(globalThis, "fetch", async (url, options) => {
    const request = new Request(url, options);
    assert.equal(request.method, "POST");
    assert.equal(request.url, "https://db.example.test/rest/v1/practice_demo_requests");
    assert.deepEqual(await request.json(), { practice_name: "Oak Dental", work_email: "office@oak.example" });
    if (code) return Response.json({ code, message: "Private database error" }, { status: 409 });
    return new Response(null, { status: 201 });
  });
  const submit = () => post(requestDemo, { practiceName: "Oak Dental", workEmail: "OFFICE@oak.example" });
  assert.deepEqual((await submit()).data, { received: true });
  code = "23505";
  assert.deepEqual((await submit()).data, { received: true });
  code = "42501";
  const failure = await submit();
  assert.equal(failure.response.status, 500);
  assert.deepEqual(failure.data, { error: "The request could not be completed." });
  assert.equal(remote.mock.callCount(), 3);
});

test("hosted BrightSmile chat is stateless and cannot read or write practice data", async (t) => {
  const settings = {
    VERCEL: "1", NEXT_PUBLIC_SUPABASE_URL: "https://db.example.test",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "test", SUPABASE_SERVICE_ROLE_KEY: "test",
    GEMINI_API_KEY: "test", RESEND_API_KEY: "test",
  };
  Object.assign(process.env, settings);
  t.after(() => { for (const key of Object.keys(settings)) delete process.env[key]; });
  const remote = t.mock.method(globalThis, "fetch", async () => { throw new Error("Unexpected provider call"); });

  const practiceId = DEMO_WIDGET_ID;
  const { data: config, response } = await call(widget, "GET", undefined, { params: { practiceId } });
  assert.equal(response.status, 200);
  assert.equal(config.practiceId, practiceId);
  assert.equal(config.sampleOnly, true);
  assert.deepEqual(config.locations.map((office) => office.name), ["Downtown", "Westside"]);
  assert.doesNotMatch(JSON.stringify(config), /@|owner_id|notification_email/);

  const ask = (message, extra) => post(chat, { practiceId, message, ...extra });
  const coverage = await ask("Do you accept Delta Dental?");
  assert.equal(coverage.response.status, 200);
  assert.match(coverage.data.reply, /BrightSmile accepts Delta Dental/);
  assert.equal(coverage.data.conversationId, undefined);
  assert.equal((await ask("What are your hours?")).data.needsLocationSelection, true);
  const west = await ask("What are your hours?", { locationId: config.locations[1].id });
  assert.match(west.data.reply, /Sat: 9:00 AM–1:00 PM/);
  assert.equal(west.data.selectedLocationId, config.locations[1].id);
  for (const spelling of ["Downtown’s", "Downtown's", "Downtowns"]) {
    const downtown = await ask(`What are ${spelling} hours?`, { locationId: west.data.selectedLocationId });
    assert.equal(downtown.data.selectedLocationId, config.locations[0].id);
    assert.match(downtown.data.reply, /Sat: Closed/);
  }
  for (const question of ["When is Westside open?", "What are Westsides hours?"]) {
    const westAgain = await ask(question, { locationId: config.locations[0].id });
    assert.equal(westAgain.data.selectedLocationId, config.locations[1].id);
    assert.match(westAgain.data.reply, /Sat: 9:00 AM–1:00 PM/);
  }
  assert.match((await ask("Can I book a Saturday cleaning?", { locationId: config.locations[0].id })).data.reply, /closed on weekends/);
  assert.match((await ask("Can I book a Saturday cleaning?", { locationId: config.locations[1].id })).data.reply, /wait for the team to confirm/);
  assert.match((await ask("Are you taking new patients?")).data.reply, /taking new patients/);
  const services = await ask("What services do you provide?");
  assert.match(services.data.reply, /cleanings, exams/);
  assert.match(services.data.sources[0].url, /\/demo-site\/services$/);
  for (const service of ["routine dental cleanings", "emergency dental care"]) {
    const { data } = await ask(`Do you offer ${service}?`);
    assert.ok(data.reply.includes(service));
    assert.match(data.sources[0].url, /\/demo-site\/services$/);
  }
  assert.match((await ask("Do you accept Medicaid?")).data.reply, /couldn’t find/);
  assert.match((await ask("How much do veneers cost?")).data.reply, /couldn’t find/);
  assert.equal((await ask("Hello", { conversationId: DEMO_PRACTICE_ID })).response.status, 404);
  assert.equal((await ask("Hello", { locationId: DEMO_PRACTICE_ID })).response.status, 404);
  assert.equal((await post(addLead, { practiceId })).response.status, 403);
  assert.equal((await post(addLead, { practiceId: DEMO_PRACTICE_ID })).response.status, 403);
  assert.equal(remote.mock.callCount(), 0);
});
