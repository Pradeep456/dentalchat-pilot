import {
  api, ApiError, emailAddress, jsonBody, optionalId, parseIntent, phoneNumber, preflight,
  publicIntent, requiredText, requirePractice, widgetTarget,
} from "@/lib/api";
import { createLead, getConversation, getPractice, listLeads, listLocations } from "@/lib/db";
import { sendLeadNotification } from "@/lib/email";

export const OPTIONS = preflight("POST");

export const GET = api(async () => {
  const practice = await requirePractice();
  const [leads, locations] = await Promise.all([listLeads(practice.id), listLocations(practice.id)]);
  const names = new Map(locations.map(({ id, name }) => [id, name]));
  return Response.json({
    leads: leads.map((lead) => ({
      ...lead,
      intent: publicIntent(lead.intent),
      location_name: lead.location_id ? names.get(lead.location_id) ?? null : null,
    })),
  });
});

export const POST = api(async (request) => {
  const body = await jsonBody(request);
  const { practiceId, demo } = widgetTarget(body.practiceId);
  if (demo) throw new ApiError(403, "This demo does not accept real inquiries.");
  const locationId = optionalId(body.locationId, "locationId");
  const conversationId = optionalId(body.conversationId, "conversationId");
  const name = requiredText(body.name, "name", 120);
  const phone = phoneNumber(body.phone);
  const email = emailAddress(body.email, "email");
  const message = requiredText(body.message, "message", 2_000);
  const intent = parseIntent(body.intent);

  const practice = await getPractice(practiceId);
  if (!practice) throw new ApiError(404, "Practice not found.");
  const [conversation, locations] = await Promise.all([
    conversationId ? getConversation(practiceId, conversationId) : null,
    listLocations(practiceId),
  ]);
  if (conversationId && !conversation) throw new ApiError(404, "Conversation not found.");
  const selectedId = locationId ?? conversation?.location_id ?? null;
  const location = locations.find(({ id }) => id === selectedId) ?? null;
  if (selectedId && !location) throw new ApiError(404, "Location not found.");

  const lead = await createLead(practiceId, {
    location_id: selectedId, conversation_id: conversationId, name, phone, email, message, intent,
  });
  const saved = await sendLeadNotification(lead, practice, location);
  return Response.json({ lead: { ...saved, intent: publicIntent(saved.intent) } }, { status: 201 });
}, "POST");
