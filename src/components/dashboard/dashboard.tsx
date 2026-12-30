"use client";

import { useState } from "react";
import { BookOpen, Code2, Inbox, LogOut, MapPin, MessagesSquare } from "lucide-react";
import { Wordmark } from "@/components/wordmark";
import { browserApi, errorText } from "@/lib/browser-api";
import type { Practice } from "@/lib/types";
import { KnowledgeTab } from "./knowledge-tab";
import { LocationsTab } from "./locations-tab";
import { ConversationsTab, LeadsTab } from "./activity-tabs";
import { SetupTab } from "./setup-tab";

const tabs = [
  { id: "setup", name: "Setup & Embed", icon: Code2 },
  { id: "knowledge", name: "Knowledge Base", icon: BookOpen },
  { id: "locations", name: "Locations & Hours", icon: MapPin },
  { id: "leads", name: "Leads", icon: Inbox },
  { id: "conversations", name: "Conversations", icon: MessagesSquare },
] as const;

export function Dashboard({ initialPractice }: { initialPractice: Practice }) {
  const [practice, setPractice] = useState(initialPractice);
  const [tab, setTab] = useState<(typeof tabs)[number]["id"]>("setup");
  const [logoutError, setLogoutError] = useState("");
  const [loggingOut, setLoggingOut] = useState(false);

  async function logout() {
    setLoggingOut(true);
    setLogoutError("");
    try {
      await browserApi("/api/auth/logout", "POST");
      // A client-side transition preserves the previous practice's dashboard state.
      window.location.replace("/login");
    } catch (error) {
      setLogoutError(errorText(error));
      setLoggingOut(false);
    }
  }

  return (
    <div className="dashboard">
      <header className="site-header">
        <div className="site-frame site-header-inner">
          <Wordmark />
          <button type="button" className="dc-button" onClick={logout} disabled={loggingOut}><LogOut size={16} aria-hidden="true" /> {loggingOut ? "Logging out…" : "Log out"}</button>
        </div>
      </header>
      <main className="site-frame dash-main">
        <p className="dc-overline">Practice dashboard</p>
        <h1>{practice.name}</h1>
        <p className="dc-muted">Manage your website chatbot, office hours, and patient inquiries.</p>
        {logoutError && <p className="dc-alert dc-error" role="alert">{logoutError}</p>}
        <nav className="dash-nav" aria-label="Dashboard">
          {tabs.map(({ id, name, icon: Icon }) => (
            <button key={id} type="button" onClick={() => setTab(id)} aria-current={tab === id ? "page" : undefined}>
              <Icon size={17} aria-hidden="true" /> {name}
            </button>
          ))}
        </nav>
        {tab === "setup" && <SetupTab practice={practice} onPractice={setPractice} />}
        {tab === "knowledge" && <KnowledgeTab practice={practice} onPractice={setPractice} />}
        {tab === "locations" && <LocationsTab />}
        {tab === "leads" && <LeadsTab />}
        {tab === "conversations" && <ConversationsTab />}
      </main>
    </div>
  );
}
