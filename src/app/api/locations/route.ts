import { adminLocation, api, jsonBody, requirePractice, requireSameOrigin } from "@/lib/api";
import { listLocations, saveLocation } from "@/lib/db";
import { locationSettings } from "@/lib/location-settings";

export const GET = api(async () => {
  const practice = await requirePractice();
  return Response.json({ locations: (await listLocations(practice.id)).map(adminLocation) });
});

export const POST = api(async (request) => {
  requireSameOrigin(request);
  const practice = await requirePractice();
  const location = await saveLocation(practice.id, locationSettings(await jsonBody(request)));
  return Response.json({ location: adminLocation(location) }, { status: 201 });
});
