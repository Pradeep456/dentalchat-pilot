export type Day = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";

export type OfficeHours = Partial<Record<Day, { open: string; close: string }[]>>;

export interface Practice {
  id: string;
  owner_id: string;
  name: string;
  website_url: string | null;
  notification_email: string;
  brand_color: string;
  widget_title: string;
  welcome_message: string;
  last_crawled_at: string | null;
  detected_locations?: LocationSuggestion[] | null;
  detected_locations_crawled_at?: string | null;
  created_at: string;
}

export interface Location {
  id: string;
  practice_id: string;
  name: string;
  address: string;
  email: string | null;
  phone: string | null;
  bookingUrl?: string;
  is_default: boolean;
  timezone: string;
  office_hours: OfficeHours;
  created_at: string;
}

export interface DocumentChunk {
  id: string;
  practice_id: string;
  location_id: string | null;
  source_url: string;
  page_title: string;
  content: string;
  embedding: number[];
  embedding_model: string;
  metadata?: { sourceType: "crawl" } | { sourceType: "upload"; docId: string; fileName: string };
  created_at: string;
}

export type KnowledgeDocument = { docId: string; fileName: string; chunksStored: number };
export type LocationSuggestion = { name: string; address: string; phone: string | null; timezone: string | null; hours: OfficeHours };

export type MatchedChunk = Omit<DocumentChunk, "embedding" | "embedding_model"> & {
  similarity: number;
};

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  created_at: string;
}

export interface Conversation {
  id: string;
  practice_id: string;
  location_id: string | null;
  messages: ChatMessage[];
  visitor_id: string | null;
  created_at: string;
  updated_at: string;
}

export type LeadIntent = "appointment" | "new_patient" | "insurance" | "general_inquiry";
export type DeliveryStatus = "pending" | "sent" | "simulated" | "failed";

export interface Lead {
  id: string;
  practice_id: string;
  location_id: string | null;
  conversation_id: string | null;
  name: string;
  phone: string;
  email: string;
  message: string;
  intent: LeadIntent;
  delivery_status: DeliveryStatus;
  notification_recipient: string | null;
  email_sent: boolean;
  email_sent_to: string | null;
  notified_at: string | null;
  created_at: string;
}
