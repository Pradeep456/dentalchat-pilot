import { createEmbeddings } from "@/lib/ai";
import { CrawlError, fetchCrawlPage, isOwnDemoUrl } from "@/lib/crawl-network";
import { replaceDocumentChunks } from "@/lib/db";
import { DEMO_PRACTICE_ID } from "@/lib/demo";
import type { Location, Practice } from "@/lib/types";

const blockTags = new Set(["title", "h1", "h2", "h3", "h4", "h5", "h6", "p", "li"]);
const hiddenTags = new Set(["noscript", "svg", "template"]);
const rawTags = new Set(["script", "style"]);
const keyPaths = /\/(services?|about(?:-us)?|locations?|contact(?:-us)?|insurance|hours|new[-_]patients?|team|faq)(?:[/-]|$)/i;
const namedEntities: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
  ndash: "–", mdash: "—", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", bull: "•", copy: "©",
};

function decodeText(value: string) {
  return value.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (literal, entity: string) => {
    if (!entity.startsWith("#")) return Object.hasOwn(namedEntities, entity.toLowerCase()) ? namedEntities[entity.toLowerCase()] : literal;
    const hex = entity[1]?.toLowerCase() === "x";
    const code = Number.parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10);
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)
      ? String.fromCodePoint(code) : "�";
  });
}

function normalizeText(value: string) {
  return decodeText(value).replace(/\s+/gu, " ").trim();
}

function scanTag(html: string, start: number) {
  let quote = "";
  for (let i = start; i < html.length; i++) {
    const char = html[i];
    if (quote) {
      if (char === quote) quote = "";
    } else if (char === '"' || char === "'") quote = char;
    else if (char === ">" || char === "<") return i;
  }
  return html.length;
}

function extractHref(attributes: string) {
  const pattern = /([^\s=<>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>]+)))?/g;
  for (const attribute of attributes.matchAll(pattern)) {
    if (attribute[1].toLowerCase() === "href") return attribute[2] ?? attribute[3] ?? attribute[4];
  }
}

export function parseDentalHtml(html: string, pageUrl: URL) {
  let title = "";
  let heading = "";
  let active = "";
  let pieces: string[] = [];
  const blocks: string[] = [];
  const links = new Set<string>();
  const hidden: string[] = [];
  let navigation = 0;

  const flush = () => {
    if (!active) return;
    const text = normalizeText(pieces.join(""));
    if (text) {
      if (active === "title") { if (!title) title = text; }
      else {
        if (!heading && /^h[1-6]$/.test(active)) heading = text;
        blocks.push(text);
      }
    }
    active = "";
    pieces = [];
  };

  for (let cursor = 0; cursor < html.length;) {
    const open = html.indexOf("<", cursor);
    if (!hidden.length && !navigation && active) pieces.push(html.slice(cursor, open < 0 ? html.length : open));
    if (open < 0) break;
    if (html.startsWith("<!--", open)) {
      const close = html.indexOf("-->", open + 4);
      if (close < 0) break;
      cursor = close + 3;
      continue;
    }
    const end = scanTag(html, open + 1);
    if (end === html.length) break;
    cursor = end + (html[end] === ">" ? 1 : 0);
    if (html[end] === "<") {
      if (!hidden.length && !navigation && active && end === open + 1) pieces.push("<");
      continue;
    }
    const match = /^(\/?)([a-z][\w:-]*)([\s\S]*)$/i.exec(html.slice(open + 1, end));
    if (!match) continue;
    const [, close, name, attributes] = match;
    const tag = name.toLowerCase();
    if (!close && rawTags.has(tag)) {
      const closing = tag === "script" ? /<\/script\s*>/gi : /<\/style\s*>/gi;
      closing.lastIndex = cursor;
      if (!closing.exec(html)) break;
      cursor = closing.lastIndex;
      continue;
    }
    if (hiddenTags.has(tag)) {
      if (close && hidden.at(-1) === tag) hidden.pop();
      else if (!close && !(tag === "svg" && /\/\s*$/.test(attributes))) hidden.push(tag);
      continue;
    }
    if (hidden.length) continue;
    if (tag === "nav") {
      if (!close) { flush(); navigation++; }
      else if (navigation) navigation--;
    }
    if (!navigation) {
      if (!close && blockTags.has(tag)) { flush(); active = tag; }
      else if (close && active === tag) flush();
      else if (!close && tag === "br" && active) pieces.push(" ");
    }

    if (!close && tag === "a" && links.size < 256) {
      const href = extractHref(attributes);
      if (!href?.trim() || href.trim().startsWith("#")) continue;
      try {
        const url = new URL(decodeText(href), pageUrl);
        if (url.origin !== pageUrl.origin || url.username || url.password || !["http:", "https:"].includes(url.protocol)) continue;
        if (/\.(?:pdf|jpe?g|png|webp|svg|zip|xml|css|js|mp[34])$/i.test(url.pathname)) continue;
        url.hash = "";
        url.search = "";
        links.add(url.href);
      } catch {}
    }
  }
  flush();
  return { page_title: (title || heading || pageUrl.pathname).slice(0, 240), text: [...new Set(blocks)].join("\n"), links: [...links] };
}

export function chunkText(input: string) {
  const text = input.replace(/\s+/gu, " ").trim();
  const chunks: string[] = [];
  for (let start = 0; start < text.length;) {
    let end = Math.min(start + 820, text.length);
    if (end < text.length) {
      const boundary = text.lastIndexOf(" ", end);
      if (boundary > start + 640) end = boundary;
    }
    chunks.push(text.slice(start, end).trim());
    if (end === text.length) break;
    const next = text.indexOf(" ", end - 110);
    start = next >= end - 110 && next < end - 70 ? next + 1 : end - 100;
  }
  return chunks;
}

function words(value: string) {
  return ` ${value.toLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
}

export function inferPageLocation(page: { page_title: string; text: string }, url: URL, locations: Location[]) {
  const identify = (text: string) => {
    const normalized = words(text);
    return locations.filter((location) => [location.name, location.address].some((term) => {
      const key = words(term);
      return key.trim().length >= 3 && normalized.includes(key);
    }));
  };
  const specific = identify(`${url.pathname} ${page.page_title}`);
  if (specific.length) return specific.length === 1 ? specific[0].id : null;
  const mentioned = identify(page.text);
  return mentioned.length === 1 ? mentioned[0].id : null;
}

export async function crawlPractice(practice: Practice, locations: Location[]) {
  if (!practice.website_url) throw new CrawlError("Add a website URL before crawling.");
  let start: URL;
  try { start = new URL(practice.website_url); }
  catch { throw new CrawlError("The practice website URL is invalid."); }
  start.hash = "";
  const deadline = Date.now() + 23_000;
  const home = await fetchCrawlPage(start, deadline);
  const isDemo = isOwnDemoUrl(home.url);
  const pages = new Map<string, ReturnType<typeof parseDentalHtml>>();
  const warnings: string[] = [];
  const pending = new Set<string>();
  const attempted = new Set([start.href, home.url.href]);
  const visit = (url: URL, html: string) => {
    const page = parseDentalHtml(html, url);
    pages.set(url.href, page);
    if (!page.text) warnings.push(`${url.pathname}: no readable text found.`);
    for (const link of page.links) {
      if (attempted.has(link)) continue;
      if (isDemo && !isOwnDemoUrl(new URL(link))) continue;
      if (pending.size < 800) pending.add(link);
    }
  };
  visit(home.url, home.html);

  for (let count = 1; pending.size && count < 12 && Date.now() < deadline; count++) {
    const link = [...pending].find((candidate) => keyPaths.test(new URL(candidate).pathname)) ?? pending.values().next().value!;
    pending.delete(link);
    attempted.add(link);
    try {
      const page = await fetchCrawlPage(new URL(link), deadline, home.url);
      attempted.add(page.url.href);
      pending.delete(page.url.href);
      if (!pages.has(page.url.href)) visit(page.url, page.html);
    } catch (error) {
      warnings.push(`${new URL(link).pathname}: ${error instanceof CrawlError ? error.message : "page could not be retrieved."}`);
    }
  }
  if (Date.now() >= deadline && pending.size) warnings.push("The crawl reached its time limit.");
  const documentChunks = [...pages.entries()].flatMap(([source_url, page]) => {
    const location_id = inferPageLocation(page, new URL(source_url), locations);
    if (page.text.length > 16_000) warnings.push(`${new URL(source_url).pathname}: only the first 16,000 characters were indexed.`);
    return chunkText(page.text.slice(0, 16_000)).map((content) => ({
      source_url, page_title: page.page_title, location_id, content,
    }));
  });
  if (!documentChunks.length) throw new CrawlError("No readable website content was found. Existing knowledge was not changed.");
  const { model, embeddings } = await createEmbeddings(
    documentChunks.map(({ page_title, content }) => `${page_title}\n${content}`),
    { useLocal: practice.id === DEMO_PRACTICE_ID },
  );
  await replaceDocumentChunks(practice.id, documentChunks.map((chunk, index) => ({
    ...chunk, embedding: embeddings[index], embedding_model: model,
  })));
  return {
    pagesCrawled: pages.size,
    chunksStored: documentChunks.length,
    sampleTitles: [...new Set([...pages.values()].map(({ page_title }) => page_title))].slice(0, 6),
    warnings,
  };
}
