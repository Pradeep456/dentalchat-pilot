"use client";

import { type FormEvent, useRef, useState } from "react";
import { ArrowRight, CircleCheck } from "lucide-react";
import { browserApi, errorText } from "@/lib/browser-api";
import styles from "./page.module.css";

export function PracticeDemoRequest() {
  const [busy, setBusy] = useState(false);
  const [received, setReceived] = useState(false);
  const [error, setError] = useState("");
  const panel = useRef<HTMLElement>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const values = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError("");
    try {
      const result = await browserApi<{ received: boolean }>("/api/practice-demo-requests", "POST", values);
      if (!result?.received) throw new Error("We couldn’t confirm your request. Please try again.");
      setReceived(true);
      panel.current?.focus();
    } catch (failed) {
      setError(errorText(failed));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section ref={panel} id="request-demo" tabIndex={-1} aria-labelledby="request-title"
      className={`${styles.frame} ${styles.practiceRequest}`}>
      <div>
        <p className={styles.label}>For dental teams</p>
        <h3 id="request-title">See it at your practice</h3>
        <p>Get a personal walkthrough of how your website could answer patient questions and send requests to the right office.</p>
      </div>
      {received ? (
        <div role="status" className={styles.requestSuccess}>
          <h4><CircleCheck size={22} aria-hidden="true" /> Request received</h4>
          <p>Thanks! Our team will follow up at your work email to arrange a time.</p>
        </div>
      ) : (
        <form method="post" onSubmit={submit} aria-labelledby="request-title" aria-describedby="request-notice">
          <label>Practice name
            <input name="practiceName" autoComplete="organization" maxLength={120} required readOnly={busy} />
          </label>
          <label>Work email
            <input name="workEmail" type="email" autoComplete="email" maxLength={254} required readOnly={busy} />
          </label>
          {error && <p className="dc-alert dc-error" role="alert">{error}</p>}
          <button type="submit" className={styles.primary} disabled={busy}>
            {busy ? "Sending…" : "Request a practice demo"} <ArrowRight size={18} aria-hidden="true" />
          </button>
          <p id="request-notice">We’ll use these details to contact you about your demo. Please don’t include patient information.</p>
        </form>
      )}
    </section>
  );
}
