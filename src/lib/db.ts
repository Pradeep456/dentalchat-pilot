import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { isSupabaseConfigured } from "@/lib/config";
import { makeDemoData } from "@/lib/demo";
import { cosine, LOCAL_EMBEDDING_MODEL, tfIdfScores } from "@/lib/embedding";
import type {
  ChatMessage, Conversation, DeliveryStatus, DocumentChunk, KnowledgeDocument, Lead, Location, LocationSuggestion, MatchedChunk, Practice,
} from "@/lib/types";

export type PracticeSettings = Partial<Pick<Practice, "name" | "website_url" | "notification_email" | "brand_color" | "widget_title" | "welcome_message">>;
export type NewLocation = Pick<Location, "name" | "address" | "email" | "timezone" | "office_hours"> &
  Partial<Pick<Location, "phone" | "is_default" | "bookingUrl">>;
type LocationRow = Omit<Location, "bookingUrl"> & { booking_url: string | null };
export type NewChunk = Omit<DocumentChunk, "id" | "practice_id" | "created_at">;
export type NewLead = Omit<Lead, "id" | "practice_id" | "delivery_status" | "notification_recipient" | "email_sent" | "email_sent_to" | "notified_at" | "created_at">;

export const defaultWidgetSettings = {
  widget_title: "DentalChat Assistant",
  welcome_message: "Hi! How can we help you today?",
};

interface LocalAccount {
  id: string;
  email: string;
  password_hash: string;
}

type DemoRequest = { practice_name: string; work_email: string };
type LocalStore = ReturnType<typeof makeDemoData> & {
  accounts: LocalAccount[];
  practiceDemoRequests?: (DemoRequest & { id: string; created_at: string })[];
};

export function localDataDirectory() {
  if (process.env.VERCEL) {
    throw new Error("Configure Supabase to use DentalChat Pilot on Vercel.");
  }
  return join(process.cwd(), ".data");
}

function client() {
  if (!isSupabaseConfigured()) return null;
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function unwrap<T>({ data, error }: { data: T; error: { message: string } | null }): T {
  if (error) throw new Error(error.message);
  return data;
}

function unwrapRequired<T>(result: { data: T | null; error: { message: string } | null }): T {
  const data = unwrap(result);
  if (data === null) throw new Error("Expected data from Supabase.");
  return data;
}

function storePath() {
  return join(localDataDirectory(), "dentalchat-store.json");
}

async function writeStore(store: LocalStore) {
  const path = storePath();
  const temporary = `${path}.${randomUUID()}.tmp`;
  await mkdir(localDataDirectory(), { recursive: true, mode: 0o700 });
  try {
    await writeFile(temporary, JSON.stringify(store), { flag: "wx", mode: 0o600 });
    await rename(temporary, path);
  } finally {
    await unlink(temporary).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
    });
  }
}

async function readStore(): Promise<LocalStore> {
  try {
    const store = JSON.parse(await readFile(storePath(), "utf8")) as LocalStore;
    store.practices = store.practices.map((row) => Object.assign({}, defaultWidgetSettings, row));
    store.locations = store.locations.map((row) => Object.assign({ phone: null, is_default: false }, row));
    store.documentChunks = store.documentChunks.map(({ title, ...row }: DocumentChunk & { title?: string }) =>
      Object.assign({ page_title: title ?? "" }, row),
    );
    store.conversations = store.conversations.map((row) => Object.assign({ visitor_id: null }, row));
    store.leads = store.leads.map((row) => Object.assign({
      email_sent: row.delivery_status === "sent",
      email_sent_to: row.notification_recipient,
    }, row));
    return store;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return { ...makeDemoData(), accounts: [] };
  }
}

let localWrites: Promise<unknown> = Promise.resolve();

function mutateStore<T>(update: (store: LocalStore) => T): Promise<T> {
  const result = localWrites.then(async () => {
    const store = await readStore();
    const value = update(store);
    await writeStore(store);
    return value;
  });
  localWrites = result.catch(() => {});
  return result;
}

function assureLocation(store: LocalStore, practiceId: string, locationId: string | null) {
  if (locationId && !store.locations.some((row) => row.practice_id === practiceId && row.id === locationId)) {
    throw new Error("Location not found");
  }
}

export async function getPractice(practiceId: string): Promise<Practice | null> {
  const db = client();
  if (db) return unwrap(await db.from("practices").select("*").eq("id", practiceId).maybeSingle());
  return (await readStore()).practices.find((row) => row.id === practiceId) ?? null;
}

export async function getPracticeByOwner(ownerId: string): Promise<Practice | null> {
  const db = client();
  if (db) return unwrap(await db.from("practices").select("*").eq("owner_id", ownerId).maybeSingle());
  return (await readStore()).practices.find((row) => row.owner_id === ownerId) ?? null;
}

export async function updatePractice(practiceId: string, settings: PracticeSettings): Promise<Practice> {
  const db = client();
  if (db) return unwrapRequired(await db.from("practices").update(settings).eq("id", practiceId).select().single());
  return mutateStore((store) => {
    const practice = store.practices.find((row) => row.id === practiceId);
    if (!practice) throw new Error("Practice not found");
    return Object.assign(practice, settings);
  });
}

export async function saveDetectedLocations(practiceId: string, crawledAt: string, locations: LocationSuggestion[]) {
  const fields = { detected_locations: locations, detected_locations_crawled_at: crawledAt };
  const db = client();
  if (db) {
    return Boolean(unwrap(await db.from("practices").update(fields)
      .eq("id", practiceId).eq("last_crawled_at", crawledAt).select("id").maybeSingle()));
  }
  return mutateStore((store) => {
    const practice = store.practices.find((row) => row.id === practiceId && row.last_crawled_at === crawledAt);
    if (!practice) return false;
    Object.assign(practice, fields);
    return true;
  });
}

export async function createLocalAccount(name: string, email: string, passwordHash: string, settings: {
  website_url?: string; notification_email?: string;
} = {}) {
  if (isSupabaseConfigured()) throw new Error("Local authentication is disabled.");
  return mutateStore((store) => {
    if (store.accounts.some((row) => row.email === email)) throw new Error("An account with this email already exists.");
    const account = { id: randomUUID(), email, password_hash: passwordHash };
    const practice: Practice = {
      id: randomUUID(), owner_id: account.id, name, website_url: settings.website_url ?? null,
      notification_email: settings.notification_email ?? email, brand_color: "#0f766e", ...defaultWidgetSettings,
      created_at: new Date().toISOString(), last_crawled_at: null,
    };
    store.accounts.push(account);
    store.practices.push(practice);
    return practice;
  });
}

export async function getLocalAccount(email: string): Promise<LocalAccount | null> {
  if (isSupabaseConfigured()) throw new Error("Local authentication is disabled.");
  return (await readStore()).accounts.find((row) => row.email === email) ?? null;
}

function fromLocationRow({ booking_url, ...location }: LocationRow): Location {
  return { ...location, bookingUrl: booking_url ?? undefined };
}

export async function listLocations(practiceId: string): Promise<Location[]> {
  const db = client();
  if (db) {
    const rows: LocationRow[] = unwrapRequired(await db.from("locations").select("*").eq("practice_id", practiceId).order("name"));
    return rows.map(fromLocationRow);
  }
  return (await readStore()).locations.filter((row) => row.practice_id === practiceId)
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function saveLocation(practiceId: string, data: NewLocation, locationId?: string): Promise<Location> {
  const db = client();
  if (db) {
    const { bookingUrl, ...fields } = data;
    const row: LocationRow = unwrapRequired(await db.rpc("save_location", {
      p_practice_id: practiceId, p_location_id: locationId ?? null,
      p_location: { ...fields, ...("bookingUrl" in data ? { booking_url: bookingUrl ?? null } : {}) },
    }).single());
    return fromLocationRow(row);
  }
  return mutateStore((store) => {
    if (!store.practices.some((row) => row.id === practiceId)) throw new Error("Practice not found");
    if (data.is_default) {
      for (const location of store.locations) {
        if (location.practice_id === practiceId && location.id !== locationId) location.is_default = false;
      }
    }
    if (locationId) {
      const location = store.locations.find((row) => row.practice_id === practiceId && row.id === locationId);
      if (!location) throw new Error("Location not found");
      return Object.assign(location, data);
    }
    const location = { ...data, phone: data.phone ?? null, is_default: data.is_default ?? false,
      id: randomUUID(), practice_id: practiceId, created_at: new Date().toISOString() };
    store.locations.push(location);
    return location;
  });
}

export async function deleteLocation(practiceId: string, locationId: string): Promise<void> {
  const db = client();
  if (db) {
    unwrap(await db.from("locations").delete().eq("practice_id", practiceId).eq("id", locationId));
    return;
  }
  return mutateStore((store) => {
    store.locations = store.locations.filter((row) => row.practice_id !== practiceId || row.id !== locationId);
    store.documentChunks = store.documentChunks.filter((row) => row.practice_id !== practiceId || row.location_id !== locationId);
    for (const record of [...store.conversations, ...store.leads]) {
      if (record.practice_id === practiceId && record.location_id === locationId) record.location_id = null;
    }
  });
}

export async function replaceDocumentChunks(practiceId: string, chunks: NewChunk[], crawledAt = new Date().toISOString()) {
  const db = client();
  if (db) {
    unwrap(await db.rpc("replace_document_chunks", {
      p_practice_id: practiceId, p_chunks: chunks, p_crawled_at: crawledAt,
    }));
    return;
  }
  await mutateStore((store) => {
    const practice = store.practices.find((row) => row.id === practiceId);
    if (!practice) throw new Error("Practice not found");
    for (const chunk of chunks) assureLocation(store, practiceId, chunk.location_id);
    store.documentChunks = [
      ...store.documentChunks.filter((row) => row.practice_id !== practiceId || row.metadata?.sourceType === "upload"),
      ...chunks.map((row) => ({ ...row, metadata: { sourceType: "crawl" as const }, id: randomUUID(), practice_id: practiceId, created_at: crawledAt })),
    ];
    practice.last_crawled_at = crawledAt;
  });
}

export async function addKnowledgeChunks(practiceId: string, chunks: NewChunk[], document: Omit<KnowledgeDocument, "chunksStored">) {
  const metadata = { sourceType: "upload" as const, ...document };
  const db = client();
  if (db) {
    unwrap(await db.from("document_chunks").insert(chunks.map((row) => ({ ...row, practice_id: practiceId, metadata }))));
  } else {
    await mutateStore((store) => {
      if (!store.practices.some(({ id }) => id === practiceId)) throw new Error("Practice not found");
      const created_at = new Date().toISOString();
      for (const chunk of chunks) assureLocation(store, practiceId, chunk.location_id);
      store.documentChunks.push(...chunks.map((row) => ({ ...row, id: randomUUID(), practice_id: practiceId, metadata, created_at })));
    });
  }
  return { ...document, chunksStored: chunks.length };
}

export async function listKnowledgeDocuments(practiceId: string) {
  const db = client();
  const documents = new Map<string, KnowledgeDocument>();
  const count = ({ metadata }: Pick<DocumentChunk, "metadata">) => {
    if (metadata?.sourceType !== "upload") return;
    const doc = documents.get(metadata.docId) ?? { docId: metadata.docId, fileName: metadata.fileName, chunksStored: 0 };
    doc.chunksStored++;
    documents.set(doc.docId, doc);
  };
  if (db) {
    for (let offset = 0; ; offset += 500) {
      const rows: Pick<DocumentChunk, "metadata">[] = unwrapRequired(await db.from("document_chunks")
        .select("metadata").eq("practice_id", practiceId).eq("metadata->>sourceType", "upload").order("id").range(offset, offset + 499));
      rows.forEach(count);
      if (rows.length < 500) break;
    }
  } else {
    (await readStore()).documentChunks.filter((row) => row.practice_id === practiceId).forEach(count);
  }
  return [...documents.values()].sort((a, b) => a.fileName.localeCompare(b.fileName) || a.docId.localeCompare(b.docId));
}

export async function deleteKnowledgeDocument(practiceId: string, docId: string) {
  const db = client();
  if (db) {
    const { error, count } = await db.from("document_chunks").delete({ count: "exact" }).eq("practice_id", practiceId)
      .eq("metadata->>sourceType", "upload").eq("metadata->>docId", docId);
    if (error) throw new Error(error.message);
    return Boolean(count);
  }
  return mutateStore((store) => {
    const before = store.documentChunks.length;
    store.documentChunks = store.documentChunks.filter((row) =>
      row.practice_id !== practiceId || row.metadata?.sourceType !== "upload" || row.metadata.docId !== docId);
    return store.documentChunks.length !== before;
  });
}

export async function matchDocumentChunks({
  practiceId, locationId, embedding, model, query, limit = 5, minSimilarity = 0,
}: {
  practiceId: string; locationId: string | null; embedding: number[]; model: string;
  query: string; limit?: number; minSimilarity?: number;
}, demoChunks?: DocumentChunk[]): Promise<MatchedChunk[]> {
  const count = Math.max(0, Math.min(limit, 50));
  const db = demoChunks ? null : client();
  if (db) {
    const rows: (Omit<MatchedChunk, "page_title"> & { title: string })[] = unwrapRequired(await db.rpc("match_document_chunks", {
      p_practice_id: practiceId, p_location_id: locationId, p_query_embedding: JSON.stringify(embedding),
      p_embedding_model: model, p_match_count: count, p_min_similarity: minSimilarity,
    }));
    return rows.map(({ title, ...row }) => ({ ...row, page_title: title }));
  }
  const candidates = (demoChunks ?? (await readStore()).documentChunks).filter((row) =>
    row.practice_id === practiceId && row.embedding_model === model &&
    (!row.location_id || row.location_id === locationId),
  );
  const lexical = model === LOCAL_EMBEDDING_MODEL
    ? tfIdfScores(query, candidates.map((row) => `${row.page_title} ${row.content}`))
    : null;
  return candidates.map(({ embedding: vector, embedding_model, ...row }, index) => ({
    ...row,
    similarity: embedding_model === LOCAL_EMBEDDING_MODEL
      ? (lexical?.[index] ?? 0) * (0.75 + 0.25 * cosine(embedding, vector))
      : cosine(embedding, vector),
  })).filter((row) => row.similarity >= minSimilarity)
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, count);
}

export async function getConversation(practiceId: string, conversationId: string): Promise<Conversation | null> {
  const db = client();
  if (db) {
    return unwrap(await db.from("conversations").select("*")
      .eq("practice_id", practiceId).eq("id", conversationId).maybeSingle());
  }
  return (await readStore()).conversations.find((row) => row.practice_id === practiceId && row.id === conversationId) ?? null;
}

export async function listConversations(practiceId: string, limit = 50): Promise<Conversation[]> {
  const db = client();
  if (db) {
    return unwrapRequired(await db.from("conversations").select("*")
      .eq("practice_id", practiceId).order("updated_at", { ascending: false }).limit(limit));
  }
  return (await readStore()).conversations.filter((row) => row.practice_id === practiceId)
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, limit);
}

export async function saveConversation(
  practiceId: string, locationId: string | null, messages: ChatMessage[], conversationId?: string,
  visitorId: string | null = null,
): Promise<Conversation> {
  const updated_at = new Date().toISOString();
  const fields = { location_id: locationId, messages, updated_at, visitor_id: visitorId };
  const db = client();
  if (db) {
    const query = conversationId
      ? db.from("conversations").update(fields).eq("practice_id", practiceId).eq("id", conversationId)
      : db.from("conversations").insert({ ...fields, practice_id: practiceId });
    return unwrapRequired(await query.select().single());
  }
  return mutateStore((store) => {
    if (!store.practices.some((row) => row.id === practiceId)) throw new Error("Practice not found");
    assureLocation(store, practiceId, locationId);
    if (conversationId) {
      const conversation = store.conversations.find((row) => row.practice_id === practiceId && row.id === conversationId);
      if (!conversation) throw new Error("Conversation not found");
      return Object.assign(conversation, fields);
    }
    const conversation = { ...fields, id: randomUUID(), practice_id: practiceId, created_at: updated_at };
    store.conversations.push(conversation);
    return conversation;
  });
}

export async function savePracticeDemoRequest(data: DemoRequest) {
  const db = client();
  if (db) {
    const { error } = await db.from("practice_demo_requests").insert(data);
    // A retry on the same UTC day should look just like the first submission.
    if (error && error.code !== "23505") throw new Error("Could not save the demo request.");
    return;
  }
  await mutateStore((store) => {
    const requests = store.practiceDemoRequests ??= [];
    const now = new Date().toISOString();
    if (requests.some((row) => row.work_email === data.work_email &&
      row.practice_name.toLowerCase() === data.practice_name.toLowerCase() &&
      row.created_at.startsWith(now.slice(0, 10)))) return;
    requests.push({ ...data, id: randomUUID(), created_at: now });
  });
}

export async function createLead(practiceId: string, data: NewLead): Promise<Lead> {
  const db = client();
  if (db) return unwrapRequired(await db.from("leads").insert({ ...data, practice_id: practiceId }).select().single());
  return mutateStore((store) => {
    if (!store.practices.some((row) => row.id === practiceId)) throw new Error("Practice not found");
    assureLocation(store, practiceId, data.location_id);
    if (data.conversation_id && !store.conversations.some((row) =>
      row.practice_id === practiceId && row.id === data.conversation_id)) {
      throw new Error("Conversation not found");
    }
    const lead: Lead = {
      ...data, id: randomUUID(), practice_id: practiceId, delivery_status: "pending",
      notification_recipient: null, email_sent: false, email_sent_to: null,
      notified_at: null, created_at: new Date().toISOString(),
    };
    store.leads.push(lead);
    return lead;
  });
}

export async function appendConversationTurn(
  practiceId: string, conversationId: string, locationId: string | null, messages: ChatMessage[], visitorId: string | null,
): Promise<Conversation> {
  const db = client();
  if (db) {
    return unwrapRequired(await db.rpc("append_conversation_turn", {
      p_practice_id: practiceId, p_conversation_id: conversationId, p_location_id: locationId,
      p_messages: messages, p_visitor_id: visitorId,
    }).single());
  }
  return mutateStore((store) => {
    assureLocation(store, practiceId, locationId);
    const conversation = store.conversations.find((row) => row.practice_id === practiceId && row.id === conversationId &&
      (!row.visitor_id || row.visitor_id === visitorId));
    if (!conversation) throw new Error("Conversation not found");
    conversation.messages.push(...messages);
    conversation.location_id = locationId;
    conversation.visitor_id ??= visitorId;
    conversation.updated_at = new Date().toISOString();
    return conversation;
  });
}

export async function listLeads(practiceId: string, limit = 100): Promise<Lead[]> {
  const db = client();
  if (db) {
    return unwrapRequired(await db.from("leads").select("*")
      .eq("practice_id", practiceId).order("created_at", { ascending: false }).limit(limit));
  }
  return (await readStore()).leads.filter((row) => row.practice_id === practiceId)
    .sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, limit);
}

export async function setLeadDelivery(
  practiceId: string, leadId: string, status: Exclude<DeliveryStatus, "pending">, recipient: string,
): Promise<Lead> {
  const fields = {
    delivery_status: status, notification_recipient: recipient,
    notified_at: status === "failed" ? null : new Date().toISOString(),
  };
  const db = client();
  if (db) {
    return unwrapRequired(await db.from("leads").update(fields)
      .eq("practice_id", practiceId).eq("id", leadId).select().single());
  }
  return mutateStore((store) => {
    const lead = store.leads.find((row) => row.practice_id === practiceId && row.id === leadId);
    if (!lead) throw new Error("Lead not found");
    return Object.assign(lead, fields, { email_sent: status === "sent", email_sent_to: recipient });
  });
}

export async function getPracticeStats(practiceId: string) {
  const db = client();
  if (db) {
    const counts = await Promise.all(["leads", "conversations", "document_chunks"].map((table) =>
      db.from(table).select("id", { head: true, count: "exact" }).eq("practice_id", practiceId),
    ));
    for (const { error } of counts) if (error) throw new Error(error.message);
    return { leads: counts[0].count ?? 0, conversations: counts[1].count ?? 0, chunks: counts[2].count ?? 0 };
  }
  const store = await readStore();
  return {
    leads: store.leads.filter((row) => row.practice_id === practiceId).length,
    conversations: store.conversations.filter((row) => row.practice_id === practiceId).length,
    chunks: store.documentChunks.filter((row) => row.practice_id === practiceId).length,
  };
}

export async function listIndexedPages(practiceId: string) {
  const db = client();
  const chunks: Pick<DocumentChunk, "source_url" | "page_title">[] = db
    ? unwrapRequired(await db.from("document_chunks").select("source_url,page_title")
      .eq("practice_id", practiceId).or("metadata->>sourceType.is.null,metadata->>sourceType.neq.upload").limit(500))
    : (await readStore()).documentChunks.filter((row) => row.practice_id === practiceId && row.metadata?.sourceType !== "upload");
  const pages = [...new Map(chunks.map(({ source_url, page_title }) => [
    source_url, { source_url, page_title },
  ])).values()].sort((a, b) => a.source_url.localeCompare(b.source_url));
  return { pages, chunksStored: chunks.length };
}

export async function listCrawledPassages(practiceId: string) {
  const db = client();
  const chunks: Pick<DocumentChunk, "source_url" | "page_title" | "content">[] = db
    ? unwrapRequired(await db.from("document_chunks").select("source_url,page_title,content")
      .eq("practice_id", practiceId).or("metadata->>sourceType.is.null,metadata->>sourceType.neq.upload")
      .order("source_url").order("id").limit(500))
    : (await readStore()).documentChunks.filter((row) => row.practice_id === practiceId && row.metadata?.sourceType !== "upload");
  return chunks.map(({ source_url, page_title, content }) => ({ source_url, page_title, content }));
}
