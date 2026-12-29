import { api, ApiError, requirePractice, requireSameOrigin } from "@/lib/api";
import { saveDetectedLocations } from "@/lib/db";
import { cachedDetectedLocations, extractPracticeLocations } from "@/lib/location-extraction";

export const GET = api(async () => {
  const locations = cachedDetectedLocations(await requirePractice());
  return Response.json({ locations: locations ?? [], cached: locations !== null });
});

export const POST = api(async (request) => {
  requireSameOrigin(request);
  const practice = await requirePractice();
  const cached = cachedDetectedLocations(practice);
  if (cached !== null) return Response.json({ locations: cached, cached: true });
  if (!practice.last_crawled_at) return Response.json({ locations: [], cached: false });
  let locations;
  try {
    locations = await extractPracticeLocations(practice.id);
  } catch {
    throw new ApiError(502, "Could not detect offices from the indexed website. Try again or add an office manually.");
  }
  if (!await saveDetectedLocations(practice.id, practice.last_crawled_at, locations)) {
    throw new ApiError(409, "The website was re-crawled while detecting offices. Detect again to use the latest pages.");
  }
  return Response.json({ locations, cached: false });
});
