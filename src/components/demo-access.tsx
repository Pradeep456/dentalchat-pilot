"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { browserApi, errorText } from "@/lib/browser-api";

export function DemoAccess({ email, password }: { email: string; password: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  async function openDemo() {
    setBusy(true);
    setNotice("");
    try {
      await browserApi("/api/auth/login", "POST", { email, password });
      router.replace("/dashboard");
      router.refresh();
    } catch (error) {
      setNotice(errorText(error));
      setBusy(false);
    }
  }

  return (
    <div className="demo-access">
      <button className="dc-button dc-hover" type="button" onClick={openDemo} disabled={busy}>
        {busy ? "Opening demo…" : "Open Demo Dashboard"} <ArrowRight size={16} aria-hidden="true" />
      </button>
      <p>Demo credentials: <code>{email}</code> / <code>{password}</code></p>
      {notice && <p className="dc-alert dc-error" role="alert">{notice}</p>}
    </div>
  );
}
