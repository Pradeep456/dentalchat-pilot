import { answerPracticeQuestion } from "@/lib/ai";
import { api, ApiError, jsonBody, locationFields, optionalId, optionalText, preflight, publicIntent, requiredText, widgetTarget } from "@/lib/api";
import { appendConversationTurn, getConversation, getPractice, listLocations, saveConversation } from "@/lib/db";
import type { ChatMessage } from "@/lib/types";

export const OPTIONS = preflight("POST");

export const POST = api(async (request) => {
  const body = await jsonBody(request);
  const { practiceId, demo } = widgetTarget(body.practiceId);
  const conversationId = optionalId(body.conversationId, "conversationId");
  const visitorId = optionalText(body.visitorId, "visitorId", 128);
  const locationId = optionalId(body.locationId, "locationId");
  const question = requiredText(body.message, "message", 1_200);

  if (demo && conversationId) throw new ApiError(404, "Conversation not found.");
  if (!demo && !(await getPractice(practiceId))) throw new ApiError(404, "Practice not found.");
  const [conversation, locations] = await Promise.all([
    conversationId ? getConversation(practiceId, conversationId) : null,
    demo ? demo.locations : listLocations(practiceId),
  ]);
  if (conversationId && (!conversation || (conversation.visitor_id && conversation.visitor_id !== visitorId))) {
    throw new ApiError(404, "Conversation not found.");
  }
  if (conversation && conversation.messages.length >= 200) throw new ApiError(409, "Start a new conversation to send another message.");
  if (locationId && !locations.some(({ id }) => id === locationId)) throw new ApiError(404, "Location not found.");

  const answer = await answerPracticeQuestion({
    practiceId, question, locations, demoChunks: demo?.documentChunks,
    // The stateless demo carries its prior office in the picker, not a conversation.
    locationId: demo ? null : locationId,
    previousLocationId: demo ? locationId : conversation?.location_id,
  });
  const timestamp = new Date().toISOString();
  const messages: ChatMessage[] = [
    { role: "user", content: question, created_at: timestamp },
    { role: "assistant", content: answer.answer, created_at: timestamp },
  ];
  const saved = demo ? null : conversationId
    ? await appendConversationTurn(practiceId, conversationId, answer.locationId, messages, visitorId)
    : await saveConversation(practiceId, answer.locationId, messages, undefined, visitorId);
  return Response.json({
    conversationId: saved?.id,
    reply: answer.answer,
    detectedIntent: publicIntent(answer.intent),
    suggestLeadCapture: answer.shouldCaptureLead,
    selectedLocationId: answer.locationId,
    needsLocationSelection: answer.needsLocation,
    officeStatus: answer.hours,
    sources: answer.sources,
    ...(answer.needsLocation ? { locations: locations.map(locationFields) } : {}),
  });
}, "POST");
