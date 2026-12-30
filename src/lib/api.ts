import { connection } from "next/server";
import { getCurrentPractice } from "@/lib/auth";
import { isSupabaseConfigured } from "@/lib/config";
import { DEMO_PRACTICE_ID, DEMO_WIDGET_ID, makeDemoData } from "@/lib/demo";
import type { LeadIntent, Location, OfficeHours } from "@/lib/types";
import { getOfficeHours } from "@/lib/hours";

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

type Parameters<T> = { params: Promise<T> };

export function api<T>(handler: (request: Request, context: Parameters<T>) => Promise<Response>, corsMethods?: string) {
  return async (request: Request, context: Parameters<T>) => {
    await connection();
    let response: Response;
    try {
      response = await handler(request, context);
    } catch (error) {
      if (error instanceof ApiError) response = Response.json({ error: error.message }, { status: error.status });
      else {
        console.error("DentalChat API request failed", error instanceof Error ? error.name : "UnknownError");
        response = Response.json({ error: "The request could not be completed." }, { status: 500 });
      }
    }
    response.headers.set("Cache-Control", "no-store");
    if (corsMethods) setCors(response, corsMethods);
    return response;
  };
}

function setCors(response: Response, methods: string) {
  response.headers.set("Access-Control-Allow-Origin", "*");
  response.headers.set("Access-Control-Allow-Methods", `${methods}, OPTIONS`);
  response.headers.set("Access-Control-Allow-Headers", "Content-Type");
  return response;
}

export function preflight(methods: string) {
  return () => setCors(new Response(null, { status: 204, headers: { "Access-Control-Max-Age": "600" } }), methods);
}

export function requireSameOrigin(request: Request) {
  const origin = request.headers.get("Origin");
  if (!origin || origin === new URL(request.url).origin) return;
  const app = process.env.NEXT_PUBLIC_APP_URL;
  if (!app || origin !== new URL(app).origin) throw new ApiError(403, "Cross-site changes are not allowed.");
}

export async function requirePractice() {
  const practice = await getCurrentPractice(true);
  if (!practice) throw new ApiError(401, "Sign in to continue.");
  return practice;
}

export async function jsonBody(request: Request): Promise<Record<string, unknown>> {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") ?? "")) {
    throw new ApiError(415, "Send a JSON request body.");
  }
  if (Number(request.headers.get("content-length")) > 32_768) throw new ApiError(413, "Request body is too large.");
  const reader = request.body?.getReader();
  if (!reader) throw new ApiError(400, "Send a JSON object.");
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 32_768) {
      void reader.cancel().catch(() => {});
      throw new ApiError(413, "Request body is too large.");
    }
    text += decoder.decode(value, { stream: true });
  }
  try {
    const parsed: unknown = JSON.parse(text + decoder.decode());
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
  } catch {}
  throw new ApiError(400, "Send a valid JSON object.");
}

export function requiredText(value: unknown, field: string, max: number, trim = true) {
  const text = typeof value === "string" ? (trim ? value.trim() : value) : "";
  if (!text || text.length > max || text.includes("\0")) {
    throw new ApiError(400, `${field} must be non-empty text up to ${max} characters.`);
  }
  return text;
}

export function optionalText(value: unknown, field: string, max: number) {
  return value == null || value === "" ? null : requiredText(value, field, max);
}

export function emailAddress(value: unknown, field: string) {
  const email = requiredText(value, field, 254).toLowerCase();
  if (!/^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>]+$/.test(email)) throw new ApiError(400, `${field} must be a valid email address.`);
  return email;
}

export function phoneNumber(value: unknown, field = "phone") {
  const phone = requiredText(value, field, 40);
  if (!/^\+?[\d ().-]+(?:\s*(?:x|ext\.?)\s*\d+)?$/i.test(phone) || phone.replace(/\D/g, "").length < 7) {
    throw new ApiError(400, `${field} must be a valid phone number.`);
  }
  return phone;
}

export function websiteUrl(value: unknown, field: string, { preserveFragment = false } = {}) {
  const input = optionalText(value, field, 2048);
  if (!input) return null;
  try {
    const url = new URL(input);
    if (["http:", "https:"].includes(url.protocol) && !url.username && !url.password) {
      if (!preserveFragment) url.hash = "";
      return url.href;
    }
  } catch {}
  throw new ApiError(400, `${field} must be an HTTP or HTTPS URL without credentials.`);
}

export function identifier(value: unknown, field: string) {
  const id = requiredText(value, field, 36).toLowerCase();
  if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/.test(id)) throw new ApiError(400, `${field} must be a UUID.`);
  return id;
}

export function optionalId(value: unknown, field: string) {
  return value == null || value === "" ? null : identifier(value, field);
}

export function widgetTarget(value: unknown) {
  const practiceId = value === DEMO_WIDGET_ID ? DEMO_PRACTICE_ID : identifier(value, "practiceId");
  const demo = practiceId === DEMO_PRACTICE_ID && isSupabaseConfigured() ? makeDemoData() : null;
  return { practiceId, demo };
}

export function locationFields(location: Location) {
  return {
    id: location.id, name: location.name, address: location.address, phone: location.phone,
    timezone: location.timezone, hours: location.office_hours, is_default: location.is_default, bookingUrl: location.bookingUrl,
  };
}

export function adminLocation(location: Location) {
  return { ...locationFields(location), notification_email: location.email, created_at: location.created_at };
}

export function publicLocation(location: Location) {
  return { ...locationFields(location), officeStatus: getOfficeHours(location.office_hours, location.timezone) };
}

export function parseHours(value: unknown): OfficeHours {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new ApiError(400, "hours must be a weekly schedule.");
  const hours: OfficeHours = {};
  const week = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
  for (const [day, intervals] of Object.entries(value)) {
    const key = week.find((entry) => entry === day);
    if (!key || !Array.isArray(intervals) || intervals.length > 5) throw new ApiError(400, "Use mon–sun and up to five open/close intervals per day.");
    hours[key] = intervals.map((slot) => {
      if (!slot || typeof slot !== "object" || typeof slot.open !== "string" || typeof slot.close !== "string" ||
        !/^([01]\d|2[0-3]):[0-5]\d$/.test(slot.open) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(slot.close) ||
        slot.open === slot.close) throw new ApiError(400, "Use different open and close times in HH:mm format.");
      return { open: slot.open, close: slot.close };
    });
  }
  return hours;
}

export function timezoneName(value: unknown) {
  const timezone = requiredText(value, "timezone", 80);
  try {
    return new Intl.DateTimeFormat("en", { timeZone: timezone }).resolvedOptions().timeZone;
  } catch {
    throw new ApiError(400, "Use a valid time zone, such as America/Chicago.");
  }
}

export function parseIntent(value: unknown): LeadIntent {
  if (value === "general" || value === "general_inquiry") return "general_inquiry";
  if (value === "appointment" || value === "new_patient" || value === "insurance") return value;
  throw new ApiError(400, "intent must be appointment, new_patient, insurance, or general.");
}

export function publicIntent(intent: LeadIntent) {
  return intent === "general_inquiry" ? "general" : intent;
}
