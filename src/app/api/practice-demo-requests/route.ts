import { api, ApiError, emailAddress, jsonBody, requiredText, requireSameOrigin } from "@/lib/api";
import { savePracticeDemoRequest } from "@/lib/db";

export const POST = api(async (request) => {
  requireSameOrigin(request);
  const body = await jsonBody(request);
  if (Object.keys(body).some((key) => key !== "practiceName" && key !== "workEmail")) {
    throw new ApiError(400, "Only a practice name and work email are accepted.");
  }
  const name = requiredText(body.practiceName, "Practice name", 120).replace(/\s+/g, " ");
  const email = emailAddress(body.workEmail, "Work email");
  await savePracticeDemoRequest({ practice_name: name, work_email: email });
  return Response.json({ received: true });
});
