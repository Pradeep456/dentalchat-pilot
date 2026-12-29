import { api, ApiError, requirePractice, requireSameOrigin } from "@/lib/api";
import { extractPracticeLocations } from "@/lib/location-extraction";

export const POST = api(async (request) => {
  requireSameOrigin(request);
  const practice = await requirePractice();
  try {
    return Response.json({ locations: await extractPracticeLocations(practice.id) });
  } catch {
    throw new ApiError(502, "Could not detect offices from the indexed website. Try again or add an office manually.");
  }
});
