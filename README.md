# DentalChat Pilot

An embeddable website chatbot and inquiry inbox for dental practices.

## Development

Use Node.js 24 and npm. Copy `.env.example` to `.env.local` if you plan to connect providers.

```sh
npm install
npm run dev
npm run lint
npm test
npm run build
npm run start
```

With no provider credentials, the app uses a seeded, single-process local demo store in `.data/dentalchat-store.json`. Local email notifications are simulated and recorded in `.data/notifications/`; they are **not** delivered. Keep the local data directory private and do not use the demo store for real patient information.

The BrightSmile demo website lives at `/demo-site`. Set `NEXT_PUBLIC_APP_URL` to the origin where the Next.js app is running if it is not `http://localhost:3000`. Only that origin's demo pages may be crawled over a private address.

The home page has a guided after-hours demo with fictional questions and inbox previews. With Supabase configured, `/demo-site` also offers free-text chat using only the BrightSmile sample pages. It does not create conversations, submit leads, send email, or call an AI provider. Use fictional information only.

In local mode the demo widget instead writes to the seeded practice so you can test the dashboard. Open it from the home page footer or log in with `demo@brightsmile.dental` / `demo1234`. The demo login is local only. To use your own practice, sign up, add a website in **Knowledge Base**, and copy the one-script embed code from **Setup & Embed**.

## Practice demo requests

The optional **Request a practice demo** form at `/#request-demo` is for prospective dental teams, not patients. It sends only the practice name and work email to `POST /api/practice-demo-requests`. Trying the patient demo does not submit this form. There is no account creation, automatic email or appointment booking.

Apply `006_practice_demo_requests.sql` before enabling hosted requests. Review `public.practice_demo_requests` in the Supabase Table Editor and follow up manually. The server can insert requests; anonymous visitors and signed-in practices have no table access. Identical requests on the same UTC day count once. In local mode the separate `practiceDemoRequests` collection is in the private demo store; use fictional contact details.

## Test an external embed

1. Sign up as a test practice, add a public dental website URL in **Knowledge Base**, and run **Crawl & Index Website**.
2. Paste the **Setup & Embed** snippet into a simple HTML page served on another local port or on your staging site. If the test page uses HTTPS, use an HTTPS app origin in the snippet. Open the test page in a private browser window: visitors don't log in, and the public practice ID in the snippet selects the correct practice without granting dashboard access.
3. Ask about a service covered by the site, then ask about something absent to try the fallback. Add two offices and ask for their hours to try location selection. Set office hours that exclude the current time to test the closed message.
4. Submit an inquiry with test contact details and confirm it appears under **Leads** for the right office. Verify inbox delivery only if you configured Resend; otherwise look for the simulated delivery status in the dashboard.

## Hosted providers

- Apply the SQL files in `supabase/migrations/` in order before using the app, including `003_knowledge_sources.sql` on existing projects. Set the Supabase URL, anon key, and server-only service-role key. If Supabase requires email confirmation, signup reports that confirmation is pending instead of creating a session; include the app's `/auth/callback` URL in the Supabase Auth redirect allowlist.
- Set the server-only `GEMINI_API_KEY` for Gemini embeddings and answer selection; no OpenAI key is needed. The defaults are `GEMINI_CHAT_MODEL=gemini-3.5-flash-lite` and `GEMINI_EMBEDDING_MODEL=gemini-embedding-001` (1536 dimensions). Alternatively, set `OPENAI_API_KEY` for OpenAI. When `AI_PROVIDER` is blank, the app prefers Gemini, then OpenAI, then local AI. Explicitly set `AI_PROVIDER=gemini`, `openai`, or `local` to override that order. The BrightSmile demo uses local AI regardless; create a separate practice to test the configured provider. If you change embedding providers or models, re-crawl each practice website.
- Set `RESEND_API_KEY` and `RESEND_FROM_EMAIL` with a verified sender for actual lead delivery.
- For Vercel, configure Supabase and set `NEXT_PUBLIC_APP_URL` to the deployed HTTPS origin. The file-backed development store is not supported on Vercel.

In **Knowledge Base**, upload public-facing PDF (text layer, no OCR), TXT, or Markdown files or add FAQ notes. Re-crawling leaves them in place. The app accepts files up to 5 MB, but on Vercel the request limit is 4.5 MB including multipart overhead; use smaller files there. Re-upload files and notes if you change embedding models. **Locations & Hours** can suggest office details from indexed website pages, but an office is only added when staff review and save it.
