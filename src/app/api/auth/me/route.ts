import { adminLocation, api, requirePractice } from "@/lib/api";
import { getPracticeStats, listLocations } from "@/lib/db";

export const GET = api(async () => {
  const practice = await requirePractice();
  const [locations, stats] = await Promise.all([listLocations(practice.id), getPracticeStats(practice.id)]);
  return Response.json({ practice, locations: locations.map(adminLocation), stats });
});
