import { localEmbedding, LOCAL_EMBEDDING_MODEL } from "@/lib/embedding";
import type { Conversation, DocumentChunk, Lead, Location, OfficeHours, Practice } from "@/lib/types";

export const DEMO_PRACTICE_ID = "bc39fc60-37c6-492f-9f01-2feb011a0001";
export const DEMO_OWNER_ID = "bc39fc60-37c6-492f-9f01-2feb011a0002";
export const DEMO_WIDGET_ID = "practice_demo_brightsmile";
export const DEMO_LOGIN_EMAIL = "demo@brightsmile.dental";
export const DEMO_LOGIN_PASSWORD = "demo1234";
const downtownId = "bc39fc60-37c6-492f-9f01-2feb011a0003";
const westsideId = "bc39fc60-37c6-492f-9f01-2feb011a0004";

export const demoPages: [string, string, string, string?][] = [
  ["/", "Welcome to BrightSmile", "BrightSmile Dental Group is accepting new patients at its Downtown and Westside offices."],
  ["/services", "Dental services", "We provide preventive dental care and offer services such as routine dental cleanings, exams, digital X-rays, fillings, crowns, and professional teeth whitening. We offer dental implants and Invisalign clear aligner consultations. We offer emergency dental care; please call the office to check availability and ask which urgent concerns we treat."],
  ["/about", "First visit", "We are taking new patients at both offices. New patients should bring a photo ID, dental insurance card, and a list of current medications to their first appointment. The BrightSmile team provides preventive and restorative dentistry and explains treatment options before you decide on care."],
  ["/insurance", "Dental insurance", "BrightSmile accepts Delta Dental, Cigna Dental, and Aetna dental PPO plans. The office can verify your dental coverage before your appointment."],
  ["/contact", "Contact BrightSmile", "If you want to book an appointment, leave a request for the scheduling team to confirm availability. To schedule a cleaning or exam, call Downtown at 312-555-0130 or Westside at 312-555-0145."],
  ["/locations", "Office locations", "Choose the Downtown office at 120 Main Street, Suite 200, or the Westside office at 45 West Park Avenue. Both offices accept new patients."],
  ["/locations/downtown", "Downtown office", "The Downtown office is located at 120 Main Street, Suite 200. The Downtown phone number is 312-555-0130. Downtown offers crowns and same-day emergency dental appointments when available. Downtown is open 8 AM–5 PM Monday through Thursday and 8 AM–4 PM Friday. Downtown is closed on weekends, so you cannot book a Saturday cleaning here.", downtownId],
  ["/locations/westside", "Westside office", "The Westside office is located at 45 West Park Avenue. The Westside phone number is 312-555-0145. Westside offers Saturday appointments and professional teeth whitening. To book a Saturday cleaning, get in touch with Westside for a time between 9 AM and 1 PM and wait for the team to confirm. Westside is open 8 AM–5 PM Monday through Thursday, 8 AM–4 PM Friday, and 9 AM–1 PM Saturday; it is closed Sunday.", westsideId],
];

export function makeDemoData() {
  const created_at = "2026-04-15T16:00:00.000Z";
  const practice: Practice = {
    id: DEMO_PRACTICE_ID,
    owner_id: DEMO_OWNER_ID,
    name: "BrightSmile Dental Group",
    website_url: new URL("/demo-site", process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").href,
    notification_email: "team@brightsmile.example",
    brand_color: "#0f766e",
    widget_title: "BrightSmile Assistant",
    welcome_message: "Hi! How can we help you today?",
    last_crawled_at: created_at,
    created_at,
  };
  const officeHours: OfficeHours = {
    mon: [{ open: "08:00", close: "17:00" }],
    tue: [{ open: "08:00", close: "17:00" }],
    wed: [{ open: "08:00", close: "17:00" }],
    thu: [{ open: "08:00", close: "17:00" }],
    fri: [{ open: "08:00", close: "16:00" }],
  };
  const locations: Location[] = [
    {
      id: downtownId,
      practice_id: practice.id,
      name: "Downtown",
      address: "120 Main Street, Suite 200",
      email: "downtown@brightsmile.example",
      phone: "+1 312-555-0130",
      is_default: true,
      timezone: "America/Chicago",
      office_hours: officeHours,
      created_at,
    },
    {
      id: westsideId,
      practice_id: practice.id,
      name: "Westside",
      address: "45 West Park Avenue",
      email: "westside@brightsmile.example",
      phone: "+1 312-555-0145",
      is_default: false,
      timezone: "America/Chicago",
      office_hours: { ...officeHours, sat: [{ open: "09:00", close: "13:00" }] },
      created_at,
    },
  ];
  const documentChunks: DocumentChunk[] = demoPages.map(([path, title, content, locationId], index) => ({
    id: `bc39fc60-37c6-492f-9f01-2feb011a00${10 + index}`,
    practice_id: practice.id,
    location_id: locationId ?? null,
    source_url: practice.website_url + path,
    page_title: title,
    content,
    embedding: localEmbedding(`${title} ${content}`),
    embedding_model: LOCAL_EMBEDDING_MODEL,
    created_at,
  }));
  const conversations: Conversation[] = [
    {
      id: "bc39fc60-37c6-492f-9f01-2feb011a0020",
      practice_id: practice.id,
      location_id: locations[0].id,
      visitor_id: null,
      messages: [
        { role: "user", content: "Do you accept Cigna Dental?", created_at },
        { role: "assistant", content: "BrightSmile accepts Delta Dental, Cigna Dental, and Aetna dental PPO plans.", created_at },
      ],
      created_at,
      updated_at: created_at,
    },
    {
      id: "bc39fc60-37c6-492f-9f01-2feb011a0021",
      practice_id: practice.id,
      location_id: locations[1].id,
      visitor_id: null,
      messages: [
        { role: "user", content: "Can I schedule a Saturday cleaning at Westside?", created_at },
        { role: "assistant", content: "Westside offers Saturday appointments and professional teeth whitening.", created_at },
      ],
      created_at,
      updated_at: created_at,
    },
  ];
  const leads: Lead[] = [
    {
      id: "bc39fc60-37c6-492f-9f01-2feb011a0030",
      practice_id: practice.id,
      location_id: locations[0].id,
      conversation_id: conversations[0].id,
      name: "Alex Sample",
      phone: "+1 312-555-0100",
      email: "alex@example.test",
      message: "Could you verify coverage for a first visit?",
      intent: "insurance",
      delivery_status: "simulated",
      notification_recipient: locations[0].email,
      email_sent: false,
      email_sent_to: locations[0].email,
      notified_at: created_at,
      created_at,
    },
    {
      id: "bc39fc60-37c6-492f-9f01-2feb011a0031",
      practice_id: practice.id,
      location_id: locations[1].id,
      conversation_id: conversations[1].id,
      name: "Taylor Example",
      phone: "+1 312-555-0110",
      email: "taylor@example.test",
      message: "I would like to book a cleaning on a Saturday.",
      intent: "appointment",
      delivery_status: "simulated",
      notification_recipient: locations[1].email,
      email_sent: false,
      email_sent_to: locations[1].email,
      notified_at: created_at,
      created_at,
    },
  ];

  return { practices: [practice], locations, documentChunks, conversations, leads };
}
