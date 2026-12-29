import { api, requirePractice, requireSameOrigin } from "@/lib/api";
import { listKnowledgeDocuments } from "@/lib/db";
import { indexKnowledgeDocument } from "@/lib/knowledge";

export const maxDuration = 60;

export const GET = api(async () => {
  const practice = await requirePractice();
  return Response.json({ documents: await listKnowledgeDocuments(practice.id) });
});

export const POST = api(async (request) => {
  requireSameOrigin(request);
  const practice = await requirePractice();
  return Response.json({ document: await indexKnowledgeDocument(request, practice.id) }, { status: 201 });
});
