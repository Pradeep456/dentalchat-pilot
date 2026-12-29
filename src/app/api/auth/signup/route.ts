import { api, ApiError, emailAddress, jsonBody, requiredText, requireSameOrigin, websiteUrl } from "@/lib/api";
import { signUpPractice } from "@/lib/auth";

export const POST = api(async (request) => {
  requireSameOrigin(request);
  const body = await jsonBody(request);
  const email = emailAddress(body.email, "email");
  const name = requiredText(body.practiceName, "practiceName", 120);
  const password = requiredText(body.password, "password", 72, false);
  if (password.length < 8 || Buffer.byteLength(password, "utf8") > 72) {
    throw new ApiError(400, "Use a password with at least 8 characters and at most 72 bytes.");
  }
  const notificationEmail = emailAddress(body.notificationEmail, "notificationEmail");
  const url = websiteUrl(body.websiteUrl, "websiteUrl");
  try {
    const result = await signUpPractice({ email, name, password, notificationEmail, websiteUrl: url ?? undefined });
    return Response.json(result, { status: result.needsEmailConfirmation ? 202 : 201 });
  } catch (error) {
    if (error instanceof Error && /already (exists|registered|been registered)/i.test(error.message)) {
      throw new ApiError(409, "An account with this email already exists.");
    }
    throw error;
  }
});
