"use client";

import Image from "next/image";
import { useState } from "react";
import {
  ArrowDown, ArrowUpRight, CalendarDays, ChevronRight, CircleCheck, CircleHelp, MapPin,
  MoonStar, RotateCcw, Send, ShieldCheck, UserRoundPlus,
} from "lucide-react";
import { PracticeDemoRequest } from "./practice-demo-request";
import { SectionLink } from "./section-nav";
import styles from "./page.module.css";

const examples = [
  {
    icon: CalendarDays,
    question: "Can I book a Saturday cleaning?",
    reply: "Westside offers Saturday appointments from 9 AM to 1 PM. I can take a request for the team to confirm when they reopen.",
    downtownReply: "Downtown is closed on Saturdays. You can ask the team about a weekday visit or choose Westside for a Saturday appointment.",
    reason: "Appointment request",
  },
  {
    icon: ShieldCheck,
    question: "Do you accept Delta Dental?",
    reply: "We accept Delta Dental PPO plans. The office can check your specific coverage before your visit.",
    reason: "Insurance question",
  },
  {
    icon: UserRoundPlus,
    question: "Are you taking new patients?",
    reply: "Yes, both our Downtown and Westside offices welcome new patients. Bring a photo ID, your insurance card, and a list of current medications.",
    reason: "New patient",
  },
  {
    icon: CircleHelp,
    question: "How much do veneers cost?",
    reply: "I couldn’t find a price for veneers in our practice information. Would you like the office to follow up?",
    reason: "General inquiry",
  },
];

export function PatientDemo() {
  const [example, setExample] = useState(examples[0]);
  const [office, setOffice] = useState("Westside");
  const [sent, setSent] = useState(false);
  const reply = office === "Downtown" && example.downtownReply ? example.downtownReply : example.reply;

  return (
    <section className={styles.demo} id="demo" aria-labelledby="demo-title">
      <div className={`${styles.frame} ${styles.demoGrid}`}>
        <div>
          <p className={styles.label}>Interactive demo</p>
          <h2 id="demo-title">It’s 8:30 PM. A patient has a question.</h2>
          <p>Try a question at BrightSmile, a fictional dental practice, then see what the front desk receives.</p>
          <div className={styles.prompts} role="group" aria-label="Sample patient questions">
            {examples.map((item) => (
              <button key={item.question} type="button" aria-pressed={example === item}
                onClick={() => { setExample(item); setSent(false); }}>
                <item.icon size={20} aria-hidden="true" />
                {item.question}
                <ChevronRight size={17} aria-hidden="true" />
              </button>
            ))}
          </div>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- The demo is a standalone HTML route handler, not a Next page. */}
          <a className={styles.textLink} href="/demo-site?chat=open">Ask your own question on the demo site <ArrowUpRight size={17} aria-hidden="true" /></a>
        </div>
        <div className={styles.chat}>
          <div className={styles.chatHeader}>
            <Image src="/pilot-mark.svg" alt="" width={36} height={36} />
            <h3>BrightSmile Dental</h3>
            <span><MoonStar size={14} aria-hidden="true" /> Office closed</span>
          </div>
          <div className={styles.exchange} aria-live="polite">
            <p>{example.question}</p>
            <p>{reply}</p>
          </div>
          <div className={styles.sample}>
            {sent ? (
              <>
                <div className={styles.receipt} role="status">
                  <h4><CircleCheck size={18} aria-hidden="true" /> {office} inbox preview</h4>
                  <p>{example.reason} · 8:30 PM</p>
                  <p>Alex Sample · (312) 555-0100</p>
                  <p>{example.question}</p>
                </div>
                <button type="button" className={styles.secondary} onClick={() => setSent(false)}>
                  <RotateCcw size={16} aria-hidden="true" /> Try again
                </button>
              </>
            ) : (
              <>
                <label className={styles.office}>
                  <MapPin size={18} aria-hidden="true" /> Preferred office
                  <select value={office} onChange={(event) => setOffice(event.target.value)}>
                    <option>Westside</option><option>Downtown</option>
                  </select>
                </label>
                <button className={styles.primary} type="button" onClick={() => setSent(true)}>
                  Send sample inquiry <Send size={16} aria-hidden="true" />
                </button>
              </>
            )}
            <p>Sample inquiry only. Nothing is saved or sent.</p>
          </div>
          {sent && <SectionLink className={`${styles.textLink} ${styles.nextStep}`} href="#request-demo">
            See it for my practice <ArrowDown size={16} aria-hidden="true" />
          </SectionLink>}
        </div>
      </div>
      <PracticeDemoRequest />
    </section>
  );
}
