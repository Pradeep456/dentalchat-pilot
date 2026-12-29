import { randomUUID } from "node:crypto";
import { createEmbeddings } from "@/lib/ai";
import { ApiError, jsonBody, optionalId, requiredText } from "@/lib/api";
import { chunkText } from "@/lib/crawler";
import { addKnowledgeChunks, listLocations } from "@/lib/db";
import { DEMO_PRACTICE_ID } from "@/lib/demo";

const maxFileBytes = 5_000_000;
const maxExtractedChars = 100_000;

async function readUpload(request: Request, contentType: string) {
  const maxRequestBytes = maxFileBytes + 16_384;
  const tooLarge = () => new ApiError(413, "Files must be 5 MB or smaller.");
  if (Number(request.headers.get("content-length")) > maxRequestBytes) throw tooLarge();
  const reader = request.body?.getReader();
  if (!reader) throw new ApiError(400, "Choose a file to upload.");
  let size = 0;
  const chunks: Uint8Array[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxRequestBytes) {
      void reader.cancel().catch(() => {});
      throw tooLarge();
    }
    chunks.push(value);
  }
  let form: FormData;
  try {
    form = await new Response(new Uint8Array(Buffer.concat(chunks)), { headers: { "Content-Type": contentType } }).formData();
  } catch {
    throw new ApiError(400, "Send a valid file upload.");
  }
  const file = form.get("file");
  if (!(file instanceof File)) throw new ApiError(400, "Choose a file to upload.");
  if (file.size > maxFileBytes) throw tooLarge();
  const fileName = requiredText(file.name, "File name", 255);
  const ext = fileName.split(".").pop()?.toLowerCase();
  if (!/\.(?:pdf|txt|md)$/i.test(fileName)) throw new ApiError(415, "Upload a PDF, TXT, or Markdown file.");
  const locationId = optionalId(form.get("locationId"), "locationId");
  let content: string;
  try {
    if (ext === "pdf") {
      const { extractText, getDocumentProxy } = await import("unpdf");
      const pdf = await getDocumentProxy(new Uint8Array(await file.arrayBuffer()), { stopAtErrors: true, maxImageSize: 16_777_216 });
      try {
        if (pdf.numPages > 60) throw new ApiError(413, "PDFs must be 60 pages or fewer.");
        content = (await extractText(pdf, { mergePages: true })).text;
      } finally {
        await pdf.loadingTask.destroy();
      }
    } else {
      content = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
    }
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(422, "This file could not be read. Use a text-based PDF or a UTF-8 text file.");
  }
  return { fileName, locationId, content };
}

export async function indexKnowledgeDocument(request: Request, practiceId: string) {
  const contentType = request.headers.get("content-type") ?? "";
  const { fileName, content, locationId } = /^multipart\/form-data;/i.test(contentType)
    ? await readUpload(request, contentType)
    : await jsonBody(request).then((data) => ({
        fileName: requiredText(data.title, "Title", 255),
        content: requiredText(data.content, "Note", 20_000),
        locationId: optionalId(data.locationId, "locationId"),
      }));
  if (locationId && !(await listLocations(practiceId)).some(({ id }) => id === locationId)) throw new ApiError(404, "Location not found.");
  const text = content.replace(/\s+/gu, " ").trim();
  if (!text || text.includes("\0")) throw new ApiError(422, "No readable text found. Scanned PDFs need a text layer.");
  if (text.length > maxExtractedChars) throw new ApiError(413, "The document contains too much text. Split it into smaller files.");
  const chunks = chunkText(text);
  const docId = randomUUID();
  const { model, embeddings } = await createEmbeddings(chunks.map((chunk) => `${fileName}\n${chunk}`), { useLocal: practiceId === DEMO_PRACTICE_ID });
  return addKnowledgeChunks(practiceId, chunks.map((chunk, index) => ({
    content: chunk, source_url: `urn:dentalchat:document:${docId}`, page_title: fileName, location_id: locationId,
    embedding: embeddings[index], embedding_model: model,
  })), { docId, fileName });
}
