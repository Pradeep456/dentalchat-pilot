import { api, ApiError } from "@/lib/api";
import { confirmPracticeEmail } from "@/lib/auth";

export const GET = api(async (request) => {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  if (!code) throw new ApiError(400, "The email confirmation link is missing a code.");
  try {
    await confirmPracticeEmail(code);
  } catch {
    throw new ApiError(400, "This email confirmation link is invalid or expired.");
  }
  return new Response(null, { status: 303, headers: { Location: "/dashboard" } });
});
