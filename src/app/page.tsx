import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import {
  ArrowRight, CalendarCheck, Check, CirclePlay, CodeXml, Globe, MapPin,
  MessageCircleMore, Plus, Settings2, Sparkles,
} from "lucide-react";
import { DemoAccess } from "@/components/demo-access";
import { Wordmark } from "@/components/wordmark";
import { isSupabaseConfigured } from "@/lib/config";
import { DEMO_LOGIN_EMAIL, DEMO_LOGIN_PASSWORD } from "@/lib/demo";
import { PatientDemo } from "./patient-demo";
import { SectionLink, SectionNav } from "./section-nav";
import styles from "./page.module.css";

export const metadata: Metadata = {
  title: "DentalChat Pilot | AI website chat for dental practices",
  description: "Answer patient questions from your own website and documents, collect appointment requests after hours, and route inquiries to the right dental office.",
};

const features = [
  {
    icon: MessageCircleMore, title: "Answers from your content",
    text: "Use your website, PDFs, and FAQs to answer questions about services, insurance, and first visits.",
  },
  {
    icon: CalendarCheck, title: "Appointment requests",
    text: "Collect contact details for a callback or send patients to your existing online booking page.",
  },
  {
    icon: MapPin, title: "Multi-location routing",
    text: "Show each office’s hours and direct inquiries to the team at the patient’s preferred location.",
  },
];

const steps = [
  {
    icon: Globe, title: "Add your website",
    text: "Enter your practice URL to index your pages. Add patient-facing documents and notes for anything your site doesn’t cover.",
  },
  {
    icon: Settings2, title: "Review your offices",
    text: "Confirm the detected locations and hours. Add an inbox and an optional booking link for each office.",
  },
  {
    icon: CodeXml, title: "Add the chat button",
    text: "Choose your colors and welcome message, test the widget, then paste one snippet into your website.",
  },
];

const questions = [
  ["Do patients need an account?", "No. Patients can open chat on your website, ask a question, and request a callback without signing in. Only your practice signs in to the dashboard."],
  ["What happens when the assistant can’t answer?", "If it can’t find an answer in your practice content, it offers to collect an inquiry for your team. You can review the conversation and add a note to cover that question in the future."],
  ["Does it book appointments on our calendar?", "No. DentalChat Pilot collects appointment requests for your staff to confirm. If an office already offers online scheduling, you can link patients to that office’s booking page from chat."],
  ["Can one account manage several locations?", "Yes. Add each office’s address, hours, time zone, and notification email. The assistant can ask which office the patient wants, and you can review inquiries from all offices in one dashboard."],
  ["How do we keep answers up to date?", "Re-scan your website from the dashboard when pages change. You can also add or replace PDFs, text files, Markdown files, and custom notes. Re-scanning does not remove these additions."],
  ["What information should we include?", "Use public practice information, not patient records or clinical notes. Chat is for general questions and appointment requests, not diagnosis or emergencies. Review your privacy requirements before collecting patient information."],
];

function StartLink() {
  return <Link className={styles.primary} href="/signup">Get started <ArrowRight size={18} aria-hidden="true" /></Link>;
}

async function LocalDashboard() {
  await connection();
  return isSupabaseConfigured() ? null : <DemoAccess email={DEMO_LOGIN_EMAIL} password={DEMO_LOGIN_PASSWORD} />;
}

function PilotIllustration() {
  return (
    <div className={styles.scene} aria-hidden="true">
      <svg className={styles.trail} viewBox="0 0 740 510" fill="none">
        <path d="M350 298C482 313 601 287 620 206C641 123 548 140 574 217C610 321 772 259 829 193" stroke="#559ce8" strokeWidth="2.5" strokeLinecap="round" strokeDasharray="7 10" />
        <path d="M88 181q2 15 14 16-12 2-14 16-2-14-14-16 12-1 14-16m450-89q2 12 12 13-10 2-12 13-2-11-12-13 10-1 12-13M142 382q2 11 11 12-9 1-11 12-1-11-10-12 9-1 10-12" fill="#fff" />
        <path d="M166 132q1 10 9 11-8 1-9 11-2-10-10-11 8-1 10-11m390 255q2 12 12 13-10 2-12 13-1-11-11-13 10-1 11-13" fill="#69a9fb" />
      </svg>
      <Image className={styles.mascot} src="/pilot.webp" alt="" width={1400} height={800} preload unoptimized />
      <p className={styles.patientBubble}>Are you open on Saturdays?</p>
      <p className={styles.replyBubble}>Yes! Our Westside office is<br />open from 9 AM to 1 PM.</p>
    </div>
  );
}

export default function Home() {
  return (
    <div className={styles.home}>
      <header className={styles.header}>
        <div className={`${styles.frame} ${styles.navbar}`}>
          <Wordmark />
          <SectionNav />
          <div className={styles.actions}><Link href="/login">Log in</Link><StartLink /></div>
        </div>
      </header>
      <main>
        <section className={styles.sky} aria-labelledby="headline">
          <div className={`${styles.frame} ${styles.hero}`}>
            <div className={styles.intro}>
              <p className={styles.eyebrow}><Sparkles size={16} aria-hidden="true" /> AI chatbot for dental practices</p>
              <h1 id="headline">Answer patient<br />questions, even<br /><span>after hours.</span></h1>
              <p className={styles.lede}>DentalChat Pilot uses your practice website to answer patient questions, capture appointment requests, and connect patients with the right office.</p>
              <div className={styles.actions}>
                <StartLink />
                <SectionLink className={styles.secondary} href="#demo"><CirclePlay size={20} aria-hidden="true" /> Try live demo</SectionLink>
              </div>
              <p className={styles.benefits}>
                <span><Check aria-hidden="true" /> One-line install</span>
                <span><Check aria-hidden="true" /> No patient login</span>
              </p>
            </div>
            <PilotIllustration />
          </div>
        </section>

        <section className={`${styles.frame} ${styles.features}`} id="features" aria-label="Features">
          {features.map(({ icon: Icon, title, text }) => (
            <div key={title}>
              <div className={styles.featureIcon}><Icon size={25} aria-hidden="true" /></div>
              <div><h2>{title}</h2><p>{text}</p></div>
            </div>
          ))}
        </section>

        <PatientDemo />

        <section className={`${styles.frame} ${styles.setup}`} id="setup" aria-labelledby="setup-title">
          <p className={styles.label}>How it works</p>
          <h2 id="setup-title">From your website to your first chat</h2>
          <ol>
            {steps.map(({ icon: Icon, title, text }, index) => (
              <li key={title}>
                <div><Icon size={26} aria-hidden="true" /><span>Step {index + 1}</span></div>
                <h3>{title}</h3><p>{text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className={`${styles.frame} ${styles.faq}`} id="faq" aria-labelledby="faq-title">
          <div><p className={styles.label}>FAQ</p><h2 id="faq-title">Questions from dental practices</h2></div>
          <div>
            {questions.map(([question, answer]) => (
              <details key={question}>
                <summary>{question}<Plus size={20} aria-hidden="true" /></summary>
                <p>{answer}</p>
              </details>
            ))}
          </div>
        </section>
        <section className={`${styles.frame} ${styles.cta}`}>
          <h2>Give patients a way to reach you after hours.</h2>
          <StartLink />
        </section>
      </main>
      <footer className={`${styles.frame} ${styles.footer}`}>
        <Wordmark />
        <div className={styles.actions}>
          <SectionLink href="#demo">Try the demo</SectionLink>
          <SectionLink href="#request-demo">Request a practice demo</SectionLink>
          <Link href="/login">Practice login</Link>
        </div>
        <Suspense fallback={null}><LocalDashboard /></Suspense>
      </footer>
    </div>
  );
}
