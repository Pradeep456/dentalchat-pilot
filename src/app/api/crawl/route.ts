import { api, ApiError, requirePractice, requireSameOrigin } from "@/lib/api";
import { CrawlError } from "@/lib/crawl-network";
import { crawlPractice } from "@/lib/crawler";
import { listIndexedPages, listLocations } from "@/lib/db";

export const maxDuration = 60;

export const GET = api(async () => {
  const practice = await requirePractice();
  return Response.json({ ...await listIndexedPages(practice.id), lastCrawledAt: practice.last_crawled_at });
});

export const POST = api(async (request) => {
  requireSameOrigin(request);
  const practice = await requirePractice();
  try {
    return Response.json(await crawlPractice(practice, await listLocations(practice.id)));
  } catch (error) {
    if (error instanceof CrawlError) throw new ApiError(422, error.message);
    throw error;
  }
});
