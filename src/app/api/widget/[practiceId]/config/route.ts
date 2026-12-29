import { api, ApiError, preflight, publicLocation, widgetPracticeId } from "@/lib/api";
import { getPractice, listLocations } from "@/lib/db";

export const OPTIONS = preflight("GET");

export const GET = api<{ practiceId: string }>(async (_request, { params }) => {
  const id = widgetPracticeId((await params).practiceId);
  const practice = await getPractice(id);
  if (!practice) throw new ApiError(404, "Practice not found.");
  const locations = await listLocations(id);
  return Response.json({
    practiceId: id,
    practiceName: practice.name,
    brand_color: practice.brand_color,
    widget_title: practice.widget_title,
    welcome_message: practice.welcome_message,
    locations: locations.map(publicLocation),
  });
}, "GET");
