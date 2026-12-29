import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { answerPracticeQuestion, createEmbeddings } from "@/lib/ai";
import { getCurrentPractice, signInDemo, signInPractice, signOutPractice, signUpPractice } from "@/lib/auth";
import { createLead, deleteLocation, getPractice, listConversations, listLeads, listLocations, replaceDocumentChunks, saveConversation, saveLocation } from "@/lib/db";
import { DEMO_PRACTICE_ID } from "@/lib/demo";
import { sendLeadNotification } from "@/lib/email";
import { cookieJar } from "./cookies.mjs";

const originalDirectory = process.cwd();
let directory;

before(async () => {
  for (const key of ["VERCEL", "NEXT_PUBLIC_APP_URL", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "AI_PROVIDER", "GEMINI_API_KEY", "OPENAI_API_KEY", "RESEND_API_KEY"]) {
    delete process.env[key];
  }
  directory = await mkdtemp(join(tmpdir(), "dentalchat-test-"));
  process.chdir(directory);
});

after(async () => {
  process.chdir(originalDirectory);
  if (directory) await rm(directory, { recursive: true, force: true });
});

test("local auth supports signup, login, logout, and rejects tampered sessions", async () => {
  assert.equal(await getCurrentPractice(), null);
  await assert.rejects(signUpPractice({ name: "Test", email: "invalid", password: "short" }), /valid email/);
  const input = { name: "Test Dental", email: "Owner@example.test", password: "example password" };
  const { practice, needsEmailConfirmation } = await signUpPractice(input);
  assert.equal(practice.notification_email, "owner@example.test");
  assert.equal(needsEmailConfirmation, false);
  assert.equal((await getCurrentPractice())?.id, practice.id);
  const saved = cookieJar.get("dentalchat-session");
  cookieJar.set("dentalchat-session", { value: saved.value + "x" });
  assert.equal(await getCurrentPractice(), null);
  await assert.rejects(signInPractice(input.email, "wrong password"), /Incorrect/);
  assert.equal((await signInPractice(input.email, input.password)).id, practice.id);
  await signOutPractice();
  assert.equal(await getCurrentPractice(), null);
  assert.equal((await signInDemo()).id, DEMO_PRACTICE_ID);
  await signOutPractice();
  const store = await readFile(join(directory, ".data", "dentalchat-store.json"), "utf8");
  assert.equal(store.includes(input.password), false);
});

test("demo answers locally, asks for a location, and falls back outside the website content", async () => {
  const practiceId = DEMO_PRACTICE_ID;
  const locations = await listLocations(practiceId);
  assert.deepEqual(locations.map(({ name }) => name), ["Downtown", "Westside"]);
  const insurance = await answerPracticeQuestion({ practiceId, locations, question: "Do you accept Cigna Dental?" });
  assert.match(insurance.answer, /BrightSmile accepts Delta Dental, Cigna Dental/);
  assert.equal(insurance.intent, "insurance");
  assert.equal(insurance.needsLocation, false);
  assert.equal(insurance.sources[0].url, "http://localhost:3000/demo-site/insurance");
  const westside = await answerPracticeQuestion({
    practiceId, locations, question: "Where is your Westside office?", previousLocationId: locations[0].id,
    now: new Date("2026-07-05T17:00:00Z"),
  });
  assert.equal(westside.locationId, locations[1].id);
  assert.match(westside.answer, /45 West Park Avenue/);
  assert.match(westside.answer, /currently closed/);
  const fallback = await answerPracticeQuestion({ practiceId, locations, question: "Do you accept MetLife Dental?" });
  assert.match(fallback.answer, /leave your contact details/);
  assert.equal(fallback.grounded, false);
  assert.equal(fallback.shouldCaptureLead, true);
});

test("new practices can replace their chunks; other tenants and locations stay isolated", async () => {
  const { practice } = await signUpPractice({ name: "Other", email: "other@example.test", password: "example password" });
  const practiceId = practice.id;
  const demoLocation = (await listLocations(DEMO_PRACTICE_ID))[0];
  const question = "Do you offer dentures?";
  assert.equal((await answerPracticeQuestion({ practiceId, question, locations: [] })).grounded, false);
  const content = "We offer dentures.";
  const { model, embeddings: [embedding] } = await createEmbeddings([content]);
  const chunk = { content, embedding, embedding_model: model, source_url: "https://other.example/dentures", page_title: "Services" };
  await assert.rejects(replaceDocumentChunks(practiceId, [{ ...chunk, location_id: demoLocation.id }]), /Location not found/);
  assert.equal((await getPractice(practiceId)).last_crawled_at, null);
  await replaceDocumentChunks(practiceId, [{ ...chunk, location_id: null }], "2026-07-06T14:00:00.000Z");
  assert.equal((await answerPracticeQuestion({ practiceId, question, locations: [] })).answer, content);
  assert.equal((await getPractice(practiceId)).last_crawled_at, "2026-07-06T14:00:00.000Z");
  assert.equal((await answerPracticeQuestion({ practiceId: DEMO_PRACTICE_ID, question, locations: [] })).grounded, false);
});

test("a lead is persisted and the local email record uses the selected office inbox", async () => {
  const { practice } = await signUpPractice({ name: "Example", email: "practice@example.test", password: "example password" });
  const location = await saveLocation(practice.id, {
    name: "South", address: "1 Example Avenue", email: "south@example.test", timezone: "UTC", office_hours: {},
  });
  const conversation = await saveConversation(practice.id, location.id, []);
  const leadInput = {
    location_id: location.id, conversation_id: conversation.id, intent: "appointment",
    name: "Sample Visitor", phone: "+1 555-0101", email: "visitor@example.test", message: "Please call me back.",
  };
  assert.deepEqual(await listLeads(practice.id), []);
  await assert.rejects(createLead(DEMO_PRACTICE_ID, leadInput), /Location not found/);
  const lead = await createLead(practice.id, leadInput);
  assert.equal(lead.delivery_status, "pending");
  const delivered = await sendLeadNotification(lead, practice, location);
  assert.equal(delivered.delivery_status, "simulated");
  assert.equal(delivered.notification_recipient, "south@example.test");
  const record = JSON.parse(await readFile(join(directory, ".data", "notifications", `${lead.id}.json`), "utf8"));
  assert.match(record.text, /Please call me back/);
  assert.equal(record.to, delivered.notification_recipient);
  await deleteLocation(practice.id, location.id);
  assert.equal((await listLeads(practice.id))[0].location_id, null);
  assert.equal((await listConversations(practice.id))[0].location_id, null);
});
