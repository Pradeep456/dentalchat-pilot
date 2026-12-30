import { demoPages, DEMO_WIDGET_ID } from "@/lib/demo";

const navigation = [
  ["/", "Home"], ["/services", "Services"], ["/locations", "Locations"], ["/about", "About us"],
  ["/insurance", "Insurance"], ["/contact", "Contact"],
];

const officeCards = `<section class="content-block"><p class="eyebrow">Find an office</p><h2>Two locations to serve you</h2>
  <div class="card-grid">
    <article><h3>Downtown</h3><p>120 Main Street, Suite 200</p><p>Monday–Thursday 8 AM–5 PM · Friday 8 AM–4 PM · Closed weekends.</p>
      <p><a href="tel:+13125550130">312-555-0130</a></p><a href="/demo-site/locations/downtown">Downtown office details</a></article>
    <article><h3>Westside</h3><p>45 West Park Avenue</p><p>Monday–Thursday 8 AM–5 PM · Friday 8 AM–4 PM · Saturday 9 AM–1 PM · Closed Sunday.</p>
      <p><a href="tel:+13125550145">312-555-0145</a></p><a href="/demo-site/locations/westside">Westside office details</a></article>
  </div></section>`;

const serviceCards = `<section class="content-block"><p class="eyebrow">How we can help</p><h2>Care for every stage of your smile</h2>
  <div class="card-grid">
    <article><h3>Cleanings and exams</h3><p>Book a routine dental cleaning, oral exam, and digital X-rays.</p></article>
    <article><h3>Implants and crowns</h3><p>Schedule a consultation to discuss dental implants, crowns, and other restorative options.</p></article>
    <article><h3>Invisalign consultations</h3><p>Ask the team whether Invisalign clear aligners are an option for you.</p></article>
    <article><h3>Emergency dental care</h3><p>Call the office for availability if you have an urgent dental concern. Same-day appointments may be available at Downtown.</p></article>
  </div></section>`;

function extraContent(path: string) {
  if (path === "/") return `<section class="content-block"><p class="eyebrow">Care close to home</p><h2>Welcome to BrightSmile</h2><p>Explore preventive and restorative dental care, clear aligner consultations, and urgent dental visits.</p><p><a href="/demo-site/services">Explore our dental services</a></p></section>${officeCards}`;
  if (path === "/services") return serviceCards;
  if (path === "/locations" || path === "/contact") return officeCards;
  if (path === "/about") return `<section class="content-block"><h2>Before your first appointment</h2><p>Book an appointment at your preferred office and let our team know if you have questions about your first visit.</p><p><a href="/demo-site/contact">Contact our scheduling team</a></p></section>`;
  if (path === "/insurance") return `<section class="content-block"><h2>Verify your insurance before visiting</h2><p>Bring your insurance card to your appointment. Contact the office to confirm your specific plan and benefits.</p><p><a href="/demo-site/contact">Contact the office</a></p></section>`;
  const downtown = path.endsWith("downtown");
  return `<section class="content-block"><h2>Call the ${downtown ? "Downtown" : "Westside"} office</h2><p><a href="tel:${downtown ? "+13125550130" : "+13125550145"}">${downtown ? "312-555-0130" : "312-555-0145"}</a></p><p><a href="/demo-site/locations">View both locations</a></p></section>`;
}

export async function GET(request: Request, { params }: { params: Promise<{ slug?: string[] }> }) {
  const path = `/${((await params).slug ?? []).join("/")}`;
  const openChat = new URL(request.url).searchParams.get("chat") === "open";
  const page = demoPages.find(([route]) => route === path);
  if (!page) return new Response("Page not found", { status: 404 });
  const [, title, content] = page;
  const links = navigation.map(([route, label]) =>
    `<a href="/demo-site${route === "/" ? "" : route}"${route === path ? ' aria-current="page"' : ""}>${label}</a>`,
  ).join("");
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title} | BrightSmile Dental Group</title><link rel="stylesheet" href="/demo-site.css"></head>
<body>
  <div class="demo-banner">DentalChat Pilot demo · Fictional practice <a href="/">Back to DentalChat Pilot</a><a href="/#request-demo">Request a practice demo</a></div>
  <header class="site-head"><div class="wrap"><a class="logo" href="/demo-site">BrightSmile <span>Dental Group</span></a>
    <nav aria-label="Main navigation">${links}</nav></div></header>
  <main>
    <section class="hero"><div class="wrap"><p class="eyebrow">Your neighborhood dental practice</p>
      <h1>${path === "/" ? "A healthier smile starts here." : title}</h1><p class="lede">${content}</p>
      <div class="actions"><a class="primary" href="/demo-site/contact">Request an appointment</a><a class="plain" href="/demo-site/locations">Find an office</a></div>
    </div></section>
    <div class="wrap">${extraContent(path)}</div>
  </main>
  <footer class="site-foot"><div class="wrap">BrightSmile Dental Group · Downtown &amp; Westside · Fictional demo site</div></footer>
  <script src="/widget.js" data-practice-id="${DEMO_WIDGET_ID}" data-open="${openChat}" async></script>
</body></html>`;
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } });
}
