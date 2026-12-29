import { api, requireSameOrigin } from "@/lib/api";
import { signOutPractice } from "@/lib/auth";

export const POST = api(async (request) => {
  requireSameOrigin(request);
  await signOutPractice();
  return Response.json({ success: true });
});
