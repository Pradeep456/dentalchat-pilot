import { api, ApiError, emailAddress, jsonBody, requiredText, requireSameOrigin } from "@/lib/api";
import { signInPractice } from "@/lib/auth";

export const POST = api(async (request) => {
  requireSameOrigin(request);
  const body = await jsonBody(request);
  const email = emailAddress(body.email, "email");
  const password = requiredText(body.password, "password", 72, false);
  try {
    return Response.json({ practice: await signInPractice(email, password) });
  } catch (error) {
    if (error instanceof Error && /incorrect email|invalid login|email not confirmed|has no practice/i.test(error.message)) {
      throw new ApiError(401, "Incorrect email or password, or email has not been confirmed.");
    }
    throw error;
  }
});
