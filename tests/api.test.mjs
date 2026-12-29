import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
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
import { GET as listLeads, POST as addLead } from "@/app/api/leads/route";
import { GET as conversations } from "@/app/api/conversations/route";
import { GET as widget } from "@/app/api/widget/[practiceId]/config/route";
import { DEMO_LOGIN_EMAIL, DEMO_LOGIN_PASSWORD, DEMO_PRACTICE_ID, DEMO_WIDGET_ID } from "@/lib/demo";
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

test("crawl, chat, and lead APIs work end to end with location scope, closed hours, fallbacks, and routing", async (t) => {
  cookieJar.clear();
  const fetched = [];
  const sites = {
    "/demo-site": '<title>Example Dental</title><p>Welcome to our dental offices.</p><nav><a href="/demo-site/archive">Archive</a><a href="/demo-site/services">Services</a><a href="/demo-site/locations/westside">Westside</a><a href="/private">Not crawlable</a><a href="/demo-site/redirect">Bad redirect</a></nav>',
    "/demo-site/archive": "<title>Archive</title><p>Archived newsletters.</p>",
    "/demo-site/services": "<title>Dental services</title><p>We offer dental cleanings and crowns.</p>",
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
  assert.equal(recrawl.data.chunksStored, 4);
  const index = (await call(indexedPages, "GET")).data;
  assert.equal(index.chunksStored, 4);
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
  assert.equal((await call(me, "GET")).data.stats.chunks, 4);
});

test("public demo alias resolves to the seeded dashboard, site widget, and chat", async () => {
  cookieJar.clear();
  const demoCredentials = { email: DEMO_LOGIN_EMAIL, password: DEMO_LOGIN_PASSWORD };
  assert.equal((await post(login, { ...demoCredentials, password: "other password" })).response.status, 401);
  assert.equal((await post(login, demoCredentials)).data.practice.id, DEMO_PRACTICE_ID);
  assert.equal((await call(me, "GET")).data.locations.length, 2);
  const config = await call(widget, "GET", undefined, { params: { practiceId: DEMO_WIDGET_ID } });
  assert.equal(config.data.practiceName, "BrightSmile Dental Group");
  const reply = await post(chat, { practiceId: DEMO_WIDGET_ID, message: "Do you offer dental implants?" });
  assert.match(reply.data.reply, /offer dental implants/);
  assert.equal((await call(indexedPages, "GET")).data.pages.length, 8);
});
