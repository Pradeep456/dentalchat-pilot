"use client";

import { Copy, MessageCircle } from "lucide-react";
import { type FormEvent, useRef, useState, useSyncExternalStore } from "react";
import { browserApi, errorText } from "@/lib/browser-api";
import type { Practice } from "@/lib/types";

const subscribe = () => () => {};
const getOrigin = () => window.location.origin;
const getServerOrigin = () => process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";

export function SetupTab({ practice, onPractice }: { practice: Practice; onPractice: (practice: Practice) => void }) {
  const origin = useSyncExternalStore(subscribe, getOrigin, getServerOrigin);
  const [color, setColor] = useState(practice.brand_color);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [copyNote, setCopyNote] = useState("");
  const [preview, setPreview] = useState(false);
  const [previewVersion, setPreviewVersion] = useState(0);
  const field = useRef<HTMLTextAreaElement>(null);
  const snippet = `<script src="${origin}/widget.js" data-practice-id="${practice.id}" async></script>`;
  const previewDocument = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Widget preview</title></head><body style="margin:24px;font:15px system-ui;color:#22403a;background:#eef6f3"><h1 style="font-size:19px">Sample dental website</h1><p>Your live widget uses the saved practice settings.</p><script src="${origin}/widget.js" data-practice-id="${practice.id}" data-open="true" async></script></body></html>`;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const { practice: updated } = await browserApi<{ practice: Practice }>("/api/practice", "PATCH",
        Object.fromEntries(new FormData(event.currentTarget)));
      onPractice(updated);
      setNotice("Widget settings saved.");
      setPreviewVersion((version) => version + 1);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setSaving(false);
    }
  }

  async function copy() {
    setCopyNote("");
    try {
      await navigator.clipboard.writeText(snippet);
      setCopyNote("Embed code copied.");
    } catch {
      field.current?.select();
      setCopyNote("The code is selected. Copy it with your keyboard.");
    }
  }

  return (
    <div className="dash-grid">
      <section className="dc-card">
        <h2>Widget settings</h2>
        <p className="dc-muted">Match the widget to your practice and choose who gets new inquiries.</p>
        <form className="dc-form" onSubmit={save}>
          <label>Brand color
            <span className="color-field"><input name="brand_color" type="color" value={color} onChange={(event) => setColor(event.target.value)} /> <code>{color}</code></span>
          </label>
          <label>Widget title<input name="widget_title" defaultValue={practice.widget_title} maxLength={80} required /></label>
          <label>Welcome message<textarea name="welcome_message" defaultValue={practice.welcome_message} rows={3} maxLength={500} required /></label>
          <label>Notification email<input name="notification_email" type="email" defaultValue={practice.notification_email} maxLength={254} required /><small>Used when a location doesn’t have its own notification inbox.</small></label>
          {notice && <p className="dc-alert" role="status">{notice}</p>}
          {error && <p className="dc-alert dc-error" role="alert">{error}</p>}
          <button type="submit" className="dc-button dc-primary" disabled={saving}>{saving ? "Saving…" : "Save settings"}</button>
        </form>
      </section>
      <section className="dc-card">
        <h2>Embed on your website</h2>
        <p className="dc-muted">Paste this snippet before the closing <code>&lt;/body&gt;</code> tag on your practice website.</p>
        <textarea className="embed-code" ref={field} rows={3} aria-label="Embed code" readOnly value={snippet} />
        <div className="dc-actions">
          <button className="dc-button dc-primary" type="button" onClick={copy}><Copy size={16} aria-hidden="true" /> Copy embed code</button>
          <button className="dc-button" type="button" onClick={() => setPreview(!preview)} aria-expanded={preview}>
            <MessageCircle size={16} aria-hidden="true" /> {preview ? "Close preview" : "Test Widget"}
          </button>
        </div>
        {copyNote && <p className="dc-alert" role="status">{copyNote}</p>}
        {preview && <iframe key={previewVersion} className="widget-preview" sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox" srcDoc={previewDocument} title="Live DentalChat widget preview" />}
      </section>
    </div>
  );
}
