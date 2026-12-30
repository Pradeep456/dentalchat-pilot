import { api, ApiError, preflight, publicLocation, widgetTarget } from "@/lib/api";
import { getPractice, listLocations } from "@/lib/db";

export const OPTIONS = preflight("GET");

export const GET = api<{ practiceId: string }>(async (_request, { params }) => {
  const { practiceId: publicId } = await params;
  const { practiceId, demo } = widgetTarget(publicId);
  const practice = demo ? demo.practices[0] : await getPractice(practiceId);
  if (!practice) throw new ApiError(404, "Practice not found.");
  const locations = demo ? demo.locations : await listLocations(practiceId);
  return Response.json({
    practiceId: demo ? publicId : practiceId,
    ...(demo && { sampleOnly: true }),
    practiceName: practice.name,
    brand_color: practice.brand_color,
    widget_title: practice.widget_title,
    welcome_message: demo ? "Welcome to the BrightSmile demo! Ask about services, insurance, or office hours. Please don’t enter personal details." : practice.welcome_message,
    locations: locations.map(publicLocation),
  });
}, "GET");
