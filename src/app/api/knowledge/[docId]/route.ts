import { api, ApiError, identifier, requirePractice, requireSameOrigin } from "@/lib/api";
import { deleteKnowledgeDocument } from "@/lib/db";

export const DELETE = api<{ docId: string }>(async (request, { params }) => {
  requireSameOrigin(request);
  const practice = await requirePractice();
  if (!await deleteKnowledgeDocument(practice.id, identifier((await params).docId, "docId"))) {
    throw new ApiError(404, "Document not found.");
  }
  return new Response(null, { status: 204 });
});
