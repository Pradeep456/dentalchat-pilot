import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Resend } from "resend";
import { isResendConfigured, isSupabaseConfigured } from "@/lib/config";
import { localDataDirectory, setLeadDelivery } from "@/lib/db";
import { DEMO_PRACTICE_ID } from "@/lib/demo";
import type { Lead, Location, Practice } from "@/lib/types";

export async function sendLeadNotification(lead: Lead, practice: Practice, location: Location | null): Promise<Lead> {
  if (lead.practice_id !== practice.id ||
    (location && (location.practice_id !== practice.id || location.id !== lead.location_id))) {
    throw new Error("Lead notification does not belong to this practice and location.");
  }
  if (lead.delivery_status === "sent" || lead.delivery_status === "simulated") return lead;
  const recipient = location?.email || practice.notification_email;
  const email = {
    to: recipient,
    subject: `New DentalChat inquiry for ${practice.name}`.replace(/[\r\n]/g, " "),
    replyTo: lead.email,
    text: [
      `Practice: ${practice.name}`,
      `Location: ${location?.name ?? "Not specified"}`,
      `Received: ${lead.created_at}`,
      `Intent: ${lead.intent.replaceAll("_", " ")}`,
      `Name: ${lead.name}`,
      `Phone: ${lead.phone}`,
      `Email: ${lead.email}`,
      "",
      "Message:",
      lead.message,
    ].join("\n"),
  };

  if (!isResendConfigured() || lead.practice_id === DEMO_PRACTICE_ID) {
    if (!isSupabaseConfigured()) {
      const directory = join(localDataDirectory(), "notifications");
      try {
        await mkdir(directory, { recursive: true, mode: 0o700 });
        await writeFile(join(directory, `${lead.id}.json`), JSON.stringify(email), { mode: 0o600 });
      } catch {
        return setLeadDelivery(practice.id, lead.id, "failed", recipient);
      }
    }
    return setLeadDelivery(practice.id, lead.id, "simulated", recipient);
  }

  const from = process.env.RESEND_FROM_EMAIL;
  if (!from) return setLeadDelivery(practice.id, lead.id, "failed", recipient);
  let status: "sent" | "failed";
  try {
    const resend = new Resend(process.env.RESEND_API_KEY);
    const { error } = await resend.emails.send({ ...email, from }, { idempotencyKey: `lead/${lead.id}` });
    status = error ? "failed" : "sent";
  } catch {
    status = "failed";
  }
  return setLeadDelivery(practice.id, lead.id, status, recipient);
}
