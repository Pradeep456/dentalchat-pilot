import { adminLocation, api, ApiError, identifier, jsonBody, requirePractice, requireSameOrigin } from "@/lib/api";
import { deleteLocation, listLocations, saveLocation } from "@/lib/db";
import { locationSettings } from "@/lib/location-settings";

export const PATCH = api<{ id: string }>(async (request, { params }) => {
  requireSameOrigin(request);
  const practice = await requirePractice();
  const id = identifier((await params).id, "location ID");
  const existing = (await listLocations(practice.id)).find((location) => location.id === id);
  if (!existing) throw new ApiError(404, "Location not found.");
  const location = await saveLocation(practice.id, locationSettings(await jsonBody(request), existing), id);
  return Response.json({ location: adminLocation(location) });
});

export const DELETE = api<{ id: string }>(async (request, { params }) => {
  requireSameOrigin(request);
  const practice = await requirePractice();
  const id = identifier((await params).id, "location ID");
  if (!(await listLocations(practice.id)).some((location) => location.id === id)) throw new ApiError(404, "Location not found.");
  await deleteLocation(practice.id, id);
  return new Response(null, { status: 204 });
});
