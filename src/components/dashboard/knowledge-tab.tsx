"use client";

import { Globe2 } from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import { browserApi, errorText } from "@/lib/browser-api";
import type { KnowledgeDocument, Practice } from "@/lib/types";

type IndexInfo = { pages: { source_url: string; page_title: string }[]; chunksStored: number; lastCrawledAt: string | null };
type CrawlSummary = { pagesCrawled: number; chunksStored: number; warnings: string[] };

export function KnowledgeTab(props: { practice: Practice; onPractice: (practice: Practice) => void }) {
  return <div className="dash-grid"><WebsiteIndex {...props} /><UploadKnowledge /></div>;
}

function WebsiteIndex({ practice, onPractice }: { practice: Practice; onPractice: (practice: Practice) => void }) {
  const [website, setWebsite] = useState(practice.website_url || "");
  const [index, setIndex] = useState<IndexInfo>();
  const [summary, setSummary] = useState<CrawlSummary>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    browserApi<IndexInfo>("/api/crawl").then(
      (data) => { if (active) setIndex(data); },
      (failure) => { if (active) setError(errorText(failure)); },
    );
    return () => { active = false; };
  }, []);

  async function crawl(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setSummary(undefined);
    try {
      const { practice: updated } = await browserApi<{ practice: Practice }>("/api/practice", "PATCH", { website_url: website });
      onPractice(updated);
      setWebsite(updated.website_url || "");
      setSummary(await browserApi<CrawlSummary>("/api/crawl", "POST"));
      const indexed = await browserApi<IndexInfo>("/api/crawl");
      setIndex(indexed);
      onPractice({ ...updated, last_crawled_at: indexed.lastCrawledAt });
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="dc-card dash-wide">
      <h2>Knowledge base</h2>
      <p className="dc-muted">Index your website so the chatbot can answer using your own content. A successful crawl replaces only website content.</p>
      <form className="dc-form" onSubmit={crawl}>
        <label>Practice website URL<input type="url" maxLength={2048} value={website} onChange={(event) => setWebsite(event.target.value)} placeholder="https://yourpractice.com" required /></label>
        <button className="dc-button dc-primary" type="submit" disabled={busy}>
          <Globe2 size={17} aria-hidden="true" /> {busy ? "Crawling & indexing…" : "Crawl & Index Website"}
        </button>
      </form>
      {busy && <p className="dc-alert" role="status">Reading your website and updating the index. This can take a moment.</p>}
      {error && <p className="dc-alert dc-error" role="alert">{error}</p>}
      {summary && <div className="dc-alert" role="status">
        Crawl complete. {summary.pagesCrawled} pages crawled and {summary.chunksStored} chunks stored.
        {summary.warnings.length > 0 && <ul>{summary.warnings.map((warning, i) => <li key={i}>{warning}</li>)}</ul>}
      </div>}
      {index ? (
        <details className="dc-details">
          <summary><strong>Indexed pages ({index.pages.length})</strong> <span>{index.chunksStored} chunks</span></summary>
          {index.lastCrawledAt && <p className="dc-muted">Last indexed {new Date(index.lastCrawledAt).toLocaleString()}</p>}
          {index.pages.length ? (
            <ul className="index-pages">
              {index.pages.map(({ source_url, page_title }) => (
                <li key={source_url}><a className="dc-link" href={source_url} target="_blank" rel="noreferrer">{page_title}</a><small>{source_url}</small></li>
              ))}
            </ul>
          ) : <p className="dc-muted">No pages indexed yet. Enter your website URL to get started.</p>}
        </details>
      ) : !error && <p className="dc-muted" role="status">Loading indexed pages…</p>}
    </section>
  );
}

function UploadKnowledge() {
  const [documents, setDocuments] = useState<KnowledgeDocument[]>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    browserApi<{ documents: KnowledgeDocument[] }>("/api/knowledge").then(
      (data) => { if (active) setDocuments(data.documents); },
      (failure) => { if (active) setError(errorText(failure)); },
    );
    return () => { active = false; };
  }, []);

  async function add(event: FormEvent<HTMLFormElement>, file: boolean) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    setNotice("");
    setError("");
    const selected = fields.get("file");
    if (selected instanceof File && selected.size > 5_000_000) {
      setError("Files must be 5 MB or smaller.");
      return;
    }
    setBusy(true);
    try {
      const { document } = await browserApi<{ document: KnowledgeDocument }>("/api/knowledge", "POST",
        file ? fields : Object.fromEntries(fields));
      setDocuments((previous) => [...(previous ?? []), document].sort((a, b) => a.fileName.localeCompare(b.fileName)));
      form.reset();
      setNotice(`Indexed ${document.fileName}.`);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  async function remove(document: KnowledgeDocument) {
    if (!window.confirm(`Remove “${document.fileName}” from the chatbot's knowledge?`)) return;
    setBusy(true);
    setNotice("");
    setError("");
    try {
      await browserApi(`/api/knowledge/${document.docId}`, "DELETE");
      setDocuments((previous) => previous?.filter(({ docId }) => docId !== document.docId));
      setNotice(`Removed ${document.fileName}.`);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  return <section className="dc-card dash-wide">
    <h2>Upload Documents &amp; Custom Notes</h2>
    <p className="dc-muted">Add public-facing material that isn&apos;t on your website. Re-crawls keep these sources. Don&apos;t upload patient records or other confidential material; the chatbot can quote what you add.</p>
    {error && <p className="dc-alert dc-error" role="alert">{error}</p>}
    {notice && <p className="dc-alert" role="status">{notice}</p>}
    {busy && <p className="dc-muted" role="status">Updating knowledge…</p>}
    <form className="dc-form" onSubmit={(event) => add(event, true)}>
      <label>Choose a PDF, TXT, or Markdown file<input name="file" type="file" accept=".pdf,.txt,.md" required /></label>
      <button className="dc-button dc-primary" type="submit" disabled={busy || !documents}>Upload &amp; index</button>
    </form>
    <details className="dc-details">
      <summary>Add custom FAQ / note</summary>
      <form className="dc-form" onSubmit={(event) => add(event, false)}>
        <label>Title<input name="title" maxLength={255} required /></label>
        <label>Content<textarea name="content" rows={4} maxLength={20_000} required /></label>
        <button className="dc-button" type="submit" disabled={busy || !documents}>Add note</button>
      </form>
    </details>
    {documents?.length ? <ul className="location-list">{documents.map((document) => <li key={document.docId}>
      <div><strong>{document.fileName}</strong><p>{document.chunksStored} {document.chunksStored === 1 ? "chunk" : "chunks"}</p></div>
      <button className="dc-button dc-small dc-danger" type="button" onClick={() => remove(document)} disabled={busy}>Delete</button>
    </li>)}</ul> : documents ? <p className="dc-muted">No documents or notes added yet.</p> : !error && <p className="dc-muted" role="status">Loading uploaded knowledge…</p>}
  </section>;
}
