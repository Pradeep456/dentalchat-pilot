"use client";

import { useEffect, useState } from "react";
import { browserApi, errorText } from "@/lib/browser-api";
import type { ChatMessage, Lead } from "@/lib/types";

type ListedLead = Omit<Lead, "intent"> & { location_name: string | null; intent: string };
type ListedConversation = {
  id: string; updated_at: string; location_name: string | null; detected_intent: string; messages: ChatMessage[];
};

const intentLabels: Record<string, string> = {
  appointment: "Appointment", new_patient: "New patient", insurance: "Insurance", general: "General",
};

function useListing<T>(key: "leads" | "conversations") {
  const [items, setItems] = useState<T[]>();
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    browserApi<Record<string, T[]>>(`/api/${key}`).then(
      (result) => { if (active) setItems(result[key]); },
      (failure) => { if (active) setError(errorText(failure)); },
    );
    return () => { active = false; };
  }, [key]);
  return { items, error };
}

function Time({ value }: { value: string }) {
  return <time dateTime={value}>{new Date(value).toLocaleString()}</time>;
}

function Intent({ intent }: { intent: string }) {
  return <span className="dc-badge">{intentLabels[intent] ?? intentLabels.general}</span>;
}

function emailStatus(lead: ListedLead) {
  const recipient = lead.email_sent_to ?? lead.notification_recipient;
  if (lead.email_sent || lead.delivery_status === "sent") return recipient ? `Sent to ${recipient}` : "Sent";
  if (lead.delivery_status === "simulated") return recipient ? `Simulated to ${recipient}` : "Simulated";
  if (lead.delivery_status === "failed") return recipient ? `Failed to send to ${recipient}` : "Failed to send";
  return "Pending";
}

export function LeadsTab() {
  const { items, error } = useListing<ListedLead>("leads");
  return (
    <section className="dc-card">
      <h2>Captured leads</h2>
      <p className="dc-muted">See who reached out and where their inquiry was routed.</p>
      {error && <p className="dc-alert dc-error" role="alert">{error}</p>}
      {!items && !error && <p role="status" className="dc-muted">Loading leads…</p>}
      {items && (items.length ? (
        <div className="table-scroll" tabIndex={0} role="region" aria-label="Captured leads table">
          <table className="dc-table">
            <thead><tr>{["Received", "Name", "Phone", "Email", "Intent", "Location", "Message", "Email delivery"].map((label) => <th key={label} scope="col">{label}</th>)}</tr></thead>
            <tbody>
              {items.map((lead) => (
                <tr key={lead.id}>
                  <td><Time value={lead.created_at} /></td><th scope="row">{lead.name}</th><td>{lead.phone}</td><td>{lead.email}</td>
                  <td><Intent intent={lead.intent} /></td><td>{lead.location_name || "Not selected"}</td><td>{lead.message}</td><td>{emailStatus(lead)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <p className="empty-state">No inquiries yet. Submit a test inquiry from your widget to see it here.</p>)}
    </section>
  );
}

export function ConversationsTab() {
  const { items, error } = useListing<ListedConversation>("conversations");
  return (
    <section className="dc-card">
      <h2>Recent conversations</h2>
      <p className="dc-muted">Review what visitors asked and how the assistant responded.</p>
      {error && <p className="dc-alert dc-error" role="alert">{error}</p>}
      {!items && !error && <p className="dc-muted" role="status">Loading conversations…</p>}
      {items && (items.length ? (
        <div className="conversation-list">
          {items.map((item) => (
            <details className="dc-details" key={item.id}>
              <summary><strong>Visitor {item.id.slice(0, 8)}</strong> <Time value={item.updated_at} />
                <span>{item.location_name || "No location"}</span> <Intent intent={item.detected_intent} /> <span>{item.messages.length} messages</span></summary>
              {item.messages.length ? (
                <ol className="transcript">
                  {item.messages.map((message, i) => (
                    <li key={i} className={message.role === "user" ? "transcript-user" : "transcript-assistant"}>
                      <strong>{message.role === "user" ? "Visitor" : "Assistant"}</strong><p>{message.content}</p>
                    </li>
                  ))}
                </ol>
              ) : <p className="dc-muted">There are no messages in this conversation.</p>}
            </details>
          ))}
        </div>
      ) : <p className="empty-state">No conversations yet. Start a test chat to see its transcript here.</p>)}
    </section>
  );
}
