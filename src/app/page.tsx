import Link from "next/link";
import { ArrowRight, CalendarDays, Globe2, MapPin, MessageCircle } from "lucide-react";
import { DemoAccess } from "@/components/demo-access";
import { isSupabaseConfigured } from "@/lib/config";
import { DEMO_LOGIN_EMAIL, DEMO_LOGIN_PASSWORD } from "@/lib/demo";

export default function Home() {
  return (
    <div className="landing">
      <header className="site-header">
        <div className="site-frame site-header-inner">
          <Link className="dc-wordmark" href="/"><MessageCircle size={19} aria-hidden="true" /> DentalChat Pilot</Link>
          <nav aria-label="Main navigation"><Link className="dc-link" href="/login">Practice Login</Link></nav>
        </div>
      </header>
      <main className="site-frame">
        <section className="hero">
          <div>
            <p className="dc-overline">A website assistant for dental practices</p>
            <h1>Help patients take the <span>next step.</span></h1>
            <p className="hero-lede">Give visitors answers from your practice website and let them leave an inquiry, even after your front desk closes.</p>
            <div className="dc-actions">
              <Link className="dc-button dc-primary" href="/signup">Practice Sign Up <ArrowRight size={16} aria-hidden="true" /></Link>
              <Link className="dc-button" href="/login">Practice Login</Link>
            </div>
            {isSupabaseConfigured() ? null : <DemoAccess email={DEMO_LOGIN_EMAIL} password={DEMO_LOGIN_PASSWORD} />}
          </div>
          <div className="hero-sample">
            <p className="dc-overline">See it on a practice site</p>
            <div className="sample-chat" aria-hidden="true">
              <div className="sample-chat-head"><MessageCircle size={19} /> BrightSmile Assistant</div>
              <div className="sample-chat-body">
                <p className="sample-message sample-visitor">Do you offer appointments on Saturday?</p>
                <p className="sample-message">Yes, our Westside office offers Saturday appointments. Would you like to leave an inquiry?</p>
              </div>
            </div>
            <Link className="dc-button dc-primary" href="/demo-site" prefetch={false}>View Live Demo Dental Site <ArrowRight size={16} aria-hidden="true" /></Link>
          </div>
        </section>
        <section className="landing-features" aria-label="Features">
          <div><Globe2 aria-hidden="true" /><h2>Answers from your site</h2><p>Index your practice pages and give visitors answers grounded in your own content.</p></div>
          <div><MapPin aria-hidden="true" /><h2>One or many offices</h2><p>Show the right office hours and route inquiries to the right location.</p></div>
          <div><CalendarDays aria-hidden="true" /><h2>Inquiries after hours</h2><p>Collect appointment requests and other questions while the office is closed.</p></div>
        </section>
      </main>
    </div>
  );
}
