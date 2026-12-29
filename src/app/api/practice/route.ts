import { api, ApiError, emailAddress, jsonBody, requiredText, requirePractice, requireSameOrigin, websiteUrl } from "@/lib/api";
import { updatePractice, type PracticeSettings } from "@/lib/db";

export const GET = api(async () => Response.json({ practice: await requirePractice() }));

export const PATCH = api(async (request) => {
  requireSameOrigin(request);
  const practice = await requirePractice();
  const body = await jsonBody(request);
  const settings: PracticeSettings = {};
  if ("name" in body) settings.name = requiredText(body.name, "name", 120);
  if ("website_url" in body) settings.website_url = websiteUrl(body.website_url, "website_url");
  if ("notification_email" in body) settings.notification_email = emailAddress(body.notification_email, "notification_email");
  if ("brand_color" in body) {
    const color = requiredText(body.brand_color, "brand_color", 7);
    if (!/^#[\da-f]{6}$/i.test(color)) throw new ApiError(400, "brand_color must be a six-digit hex color.");
    settings.brand_color = color;
  }
  if ("widget_title" in body) settings.widget_title = requiredText(body.widget_title, "widget_title", 80);
  if ("welcome_message" in body) settings.welcome_message = requiredText(body.welcome_message, "welcome_message", 500);
  return Response.json({ practice: Object.keys(settings).length ? await updatePractice(practice.id, settings) : practice });
});
