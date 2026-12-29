export function isSupabaseConfigured() {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY &&
    process.env.SUPABASE_SERVICE_ROLE_KEY,
  );
}

export function isOpenAIConfigured() {
  return Boolean(process.env.OPENAI_API_KEY);
}

export function isGeminiConfigured() {
  return Boolean(process.env.GEMINI_API_KEY);
}

export function getAIProvider(): "gemini" | "openai" | "local" {
  const provider = process.env.AI_PROVIDER?.trim().toLowerCase();
  if (provider === "gemini" || provider === "openai" || provider === "local") return provider;
  if (provider) throw new Error("AI_PROVIDER must be gemini, openai, or local.");
  if (isGeminiConfigured()) return "gemini";
  return isOpenAIConfigured() ? "openai" : "local";
}

export function isResendConfigured() {
  return Boolean(process.env.RESEND_API_KEY);
}
