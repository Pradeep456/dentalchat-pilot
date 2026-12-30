import { createEmbeddings } from "@/lib/ai";
import { CrawlError, fetchCrawlPage, isOwnDemoUrl } from "@/lib/crawl-network";
import { replaceDocumentChunks } from "@/lib/db";
import { DEMO_PRACTICE_ID } from "@/lib/demo";
import type { Location, Practice } from "@/lib/types";

const blockTags = new Set(["title", "h1", "h2", "h3", "h4", "h5", "h6", "p", "li"]);
const sectionTags = new Set(["section", "article", "aside", "main"]);
const hiddenTags = new Set(["noscript", "svg", "template"]);
const rawTags = new Set(["script", "style"]);
const keyPaths = /\/(services?|about(?:-us)?|locations?|contact(?:-us)?|insurance|hours|new[-_]patients?|team|faq)(?:[/-]|$)/i;
const comparisonClause = /\b(?:unlike|in contrast (?:to|with)|compared (?:to|with)|as opposed to)\s+.*?(?=[,;:.!?—]|\s–\s|$)/giu;
const exclusiveAvailability = /\b(?:(?:only|solely|exclusively)(?:\s+\w+){0,3}?\s+(?:at|in|from)|(?:exclusive|limited)\s+to)\s+/i;
const officeListWords = ["and", "or", "our", "the", "office", "offices", "location", "locations"].map(words);
const sentences = new Intl.Segmenter("en", { granularity: "sentence" });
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
  const blocks: ({ text: string; level: number } | { boundary: "start" | "end" })[] = [];
  const links = new Set<string>();
  const hidden: string[] = [];
  let navigation = 0;

  const flush = () => {
    if (!active) return;
    const text = normalizeText(pieces.join(""));
    if (text) {
      if (active === "title") { if (!title) title = text; }
      else {
        const level = active.startsWith("h") ? Number(active[1]) : 0;
        if (!heading && level) heading = text;
        blocks.push({ text, level });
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
      if (sectionTags.has(tag)) {
        // List items can contain sectioning elements without ending the item.
        if (active === "li") pieces.push(" ");
        else flush();
        blocks.push({ boundary: close ? "end" : "start" });
      } else if (!close && blockTags.has(tag)) { flush(); active = tag; }
      else if (close && (active === tag || (active === "li" && (tag === "ul" || tag === "ol")))) flush();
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
  return { page_title: (title || heading || pageUrl.pathname).slice(0, 240), hasTitle: Boolean(title), blocks, links: [...links] };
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

function listStops(part: string, listLength: number, forward: boolean) {
  // Track breaks between names in normalized coordinates. A single known name may span a break.
  const stops = new Map<number, "clause" | "sentence">();
  let offset = forward ? 0 : listLength - 1;
  for (const { segment } of sentences.segment(part)) {
    for (const clause of segment.split(/\.(?!\s*,)|[:—]|\s–\s/u)) {
      const text = words(clause).trim();
      if (!text) continue;
      offset += (forward ? 1 : -1) * (text.length + 1);
      stops.set(offset, "clause");
    }
    stops.set(offset, "sentence");
  }
  return stops;
}

export function chunkPage(page: ReturnType<typeof parseDentalHtml>, url: URL, locations: Location[]) {
  const offices = locations.map(({ id, name, address }) => ({
    id, terms: [name, address].map(words).filter((term) => term.trim().length >= 3),
  }));
  const officeTerms = [...new Set(offices.flatMap(({ terms }) => terms))].sort((a, b) => b.length - a.length);
  function identify(text: string) {
    const normalized = words(text);
    return offices.filter(({ terms }) => terms.some((term) => normalized.includes(term))).map(({ id }) => id);
  }
  function restrictedOffices(description: string) {
    const subject = description.replace(comparisonClause, " ");
    const prefix = exclusiveAvailability.exec(subject);
    const marker = prefix ?? /\s+(?:only|exclusively)[.!]?$/i.exec(subject);
    if (!marker) return [];
    const parts = (prefix ? subject.slice(marker.index + marker[0].length) : subject.slice(0, marker.index)).split(";");
    if (!prefix) parts.reverse();
    const matched = new Set<string>();
    for (const part of parts) {
      const list = words(part);
      const stops = listStops(part, list.length, Boolean(prefix));
      const names: string[] = [];
      let length = 0;
      const adjacent = (term: string) => prefix ? list.startsWith(term, length) : list.endsWith(term, list.length - length);
      while (length < list.length - 1) {
        const name = officeTerms.find(adjacent);
        if (name) names.push(name);
        const term = name ?? officeListWords.find(adjacent);
        if (!term) break;
        length += term.length - 1;
        if (stops.has(length)) break;
      }
      // After a semicolon accept another list entry, not a new clause like “Westside can refer you”.
      const complete = length === list.length - 1;
      if (!names.length || (matched.size && !complete && stops.get(length) !== "sentence")) break;
      for (const name of names) matched.add(name);
      if (!complete) break;
    }
    return offices.filter(({ terms }) => terms.some((term) => matched.has(term))).map(({ id }) => id);
  }

  const pageOffices = identify(`${url.pathname} ${page.hasTitle ? page.page_title : ""}`);
  let headings: { level: number; scope: string[] }[] = [];
  const sections: (typeof headings)[] = [];
  const groups = new Map<string | null, Set<string>>();
  let label: { text: string; level: number; usedBy: Set<string | null> } | undefined;
  let remaining = 16_000;
  let truncated = false;
  for (let index = 0; index < page.blocks.length; index++) {
    const block = page.blocks[index];
    if ("boundary" in block || block.level) label = undefined;
    if ("boundary" in block) {
      if (block.boundary === "start") sections.push([...headings]);
      else headings = sections.pop() ?? headings;
      continue;
    }
    if (remaining <= 0) { truncated = true; break; }
    const { level, text } = block;
    // A named heading scopes its section, but a mention in a paragraph scopes only that block.
    while (level && headings.length && headings.at(-1)!.level >= level) headings.pop();
    const inherited = headings.at(-1)?.scope ?? [];
    // The restriction governs both the service description and its follow-up details.
    const firstDescription = label?.usedBy.size === 0;
    const restricted = firstDescription ? restrictedOffices(text) : [];
    if (label && restricted.length) headings.push({ level: label.level, scope: restricted });
    // Comparison objects are not the offices offering the service. Keep the original quote intact.
    const subject = !level && inherited.length ? text.replace(comparisonClause, " ") : text;
    const mentioned = pageOffices.length === 1 ? pageOffices : identify(subject);
    const scope = restricted.length ? restricted : mentioned.length ? mentioned : inherited;
    if (level && mentioned.length) headings.push({ level, scope });
    // Index the service label once per scope that actually has a description.
    const next = page.blocks[index + 1];
    if (level && !mentioned.length && next && "text" in next && !next.level) {
      label = { text, level, usedBy: new Set() };
      continue;
    }
    const shared = !scope.length || (scope.length > 1 && scope.length === offices.length);
    const content = label && firstDescription ? `${label.text} ${text}` : text;
    let added = false;
    for (const id of shared ? [null] : scope) {
      const group = groups.get(id) ?? new Set<string>();
      const prefix = label && !firstDescription && !label.usedBy.has(id) ? `${label.text} ` : "";
      label?.usedBy.add(id);
      if (group.has(prefix + content)) continue;
      group.add(prefix + content.slice(0, remaining));
      groups.set(id, group);
      added = true;
    }
    if (!added) continue;
    if (content.length > remaining) { truncated = true; break; }
    remaining -= content.length + 1;
  }
  // Split before overlapping chunks are generated so office-only details never bleed into shared chunks.
  const chunks = [...groups].flatMap(([location_id, blocks]) =>
    chunkText([...blocks].join("\n")).map((content) => ({ location_id, content })));
  return { chunks, truncated };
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
  const pages = new Map<string, string>();
  const documentChunks: { source_url: string; page_title: string; location_id: string | null; content: string }[] = [];
  const warnings: string[] = [];
  const pending = new Set<string>();
  const attempted = new Set([start.href, home.url.href]);
  const visit = (url: URL, html: string) => {
    const page = parseDentalHtml(html, url);
    const { chunks, truncated } = chunkPage(page, url, locations);
    // A fallback heading may describe only one office, not every search result.
    const mixed = chunks.some((chunk) => chunk.location_id !== chunks[0].location_id);
    const page_title = !page.hasTitle && mixed ? url.pathname.slice(0, 240) : page.page_title;
    pages.set(url.href, page_title);
    if (!chunks.length) warnings.push(`${url.pathname}: no readable text found.`);
    if (truncated) warnings.push(`${url.pathname}: only the first 16,000 characters were indexed.`);
    for (const chunk of chunks) documentChunks.push({ source_url: url.href, page_title, ...chunk });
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
    sampleTitles: [...new Set(pages.values())].slice(0, 6),
    warnings,
  };
}
