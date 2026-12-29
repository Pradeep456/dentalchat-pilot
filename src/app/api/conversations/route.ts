import { detectLeadIntent } from "@/lib/ai";
import { api, publicIntent, requirePractice } from "@/lib/api";
import { listConversations, listLocations } from "@/lib/db";

export const GET = api(async () => {
  const practice = await requirePractice();
  const [conversations, locations] = await Promise.all([listConversations(practice.id), listLocations(practice.id)]);
  const names = new Map(locations.map(({ id, name }) => [id, name]));
  return Response.json({ conversations: conversations.map(({ id, practice_id, location_id, messages, created_at, updated_at }) => ({
    id, practice_id, location_id, messages, created_at, updated_at,
    location_name: location_id ? names.get(location_id) ?? null : null,
    detected_intent: publicIntent(detectLeadIntent(messages.findLast((message) => message.role === "user")?.content ?? "")),
  })) });
});
