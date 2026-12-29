"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { ArrowRight, MessageCircle } from "lucide-react";
import { browserApi, errorText } from "@/lib/browser-api";

export function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmation, setConfirmation] = useState(false);
  const signingUp = mode === "signup";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const values = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError("");
    try {
      const result = await browserApi<{ needsEmailConfirmation?: boolean }>(`/api/auth/${mode}`, "POST", values);
      if (result.needsEmailConfirmation) {
        setConfirmation(true);
        setBusy(false);
        return;
      }
      router.replace("/dashboard");
      router.refresh();
    } catch (failed) {
      setError(errorText(failed));
      setBusy(false);
    }
  }

  return (
    <main className="auth-page">
      <section className="dc-card auth-card">
        <Link className="dc-wordmark" href="/"><MessageCircle size={19} aria-hidden="true" /> DentalChat Pilot</Link>
        <h1>{signingUp ? "Create your practice account" : "Practice login"}</h1>
        <p className="dc-muted">{signingUp ? "Set up your website assistant and start capturing inquiries." : "Sign in to manage your chatbot and patient inquiries."}</p>
        {confirmation ? (
          <p className="dc-alert" role="status">Check your email and follow the confirmation link to finish setting up your practice.</p>
        ) : (
          <form className="dc-form" onSubmit={submit}>
            {signingUp && <label>Practice name<input name="practiceName" autoComplete="organization" maxLength={120} required /></label>}
            <label>Email<input name="email" type="email" autoComplete="email" maxLength={254} required /></label>
            <label>Password<input name="password" type="password" autoComplete={signingUp ? "new-password" : "current-password"} minLength={signingUp ? 8 : undefined} maxLength={72} required /></label>
            {signingUp && <>
              <label>Website <span className="dc-muted">(optional)</span><input name="websiteUrl" type="url" autoComplete="url" placeholder="https://yourpractice.com" maxLength={2048} /></label>
              <label>Notification email<input name="notificationEmail" type="email" autoComplete="off" maxLength={254} required /><small>New inquiries will be sent here.</small></label>
            </>}
            {error && <p className="dc-alert dc-error" role="alert">{error}</p>}
            <button className="dc-button dc-primary" disabled={busy} type="submit">
              {busy ? "Please wait…" : signingUp ? "Create practice account" : "Log in"} <ArrowRight size={16} aria-hidden="true" />
            </button>
          </form>
        )}
        <p className="auth-switch">
          {signingUp ? "Already have an account? " : "New to DentalChat Pilot? "}
          <Link className="dc-link" href={signingUp ? "/login" : "/signup"}>{signingUp ? "Log in" : "Practice Sign Up"}</Link>
        </p>
      </section>
    </main>
  );
}
