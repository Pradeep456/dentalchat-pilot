import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { link, mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createServerClient } from "@supabase/ssr";
import { compare, hash } from "bcryptjs";
import { cookies } from "next/headers";
import { isSupabaseConfigured } from "@/lib/config";
import { createLocalAccount, getLocalAccount, getPracticeByOwner, localDataDirectory } from "@/lib/db";
import { DEMO_LOGIN_EMAIL, DEMO_LOGIN_PASSWORD, DEMO_OWNER_ID } from "@/lib/demo";
import type { Practice } from "@/lib/types";

const cookieName = "dentalchat-session";
const sessionDuration = 60 * 60 * 24 * 7;

async function supabaseAuth(writable = false) {
  const store = await cookies();
  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (!writable ? () => {} : (items) => {
        for (const { name, value, options } of items) store.set(name, value, options);
      }),
    },
  }).auth;
}

async function sessionKey() {
  const directory = localDataDirectory();
  const path = join(directory, "session-key");
  try {
    return await readFile(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const temporary = `${path}.${randomUUID()}.tmp`;
  await writeFile(temporary, randomBytes(32), { flag: "wx", mode: 0o600 });
  try {
    await link(temporary, path).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "EEXIST") throw error;
    });
  } finally {
    await unlink(temporary);
  }
  return readFile(path);
}

async function sign(value: string) {
  return createHmac("sha256", await sessionKey()).update(value).digest("base64url");
}

async function setLocalSession(ownerId: string) {
  const expires = Math.floor(Date.now() / 1000) + sessionDuration;
  const payload = `${ownerId}.${expires}`;
  const appUrl = process.env.NEXT_PUBLIC_APP_URL;
  const secure = appUrl ? new URL(appUrl).protocol === "https:" : process.env.NODE_ENV === "production";
  (await cookies()).set(cookieName, `${payload}.${await sign(payload)}`, {
    path: "/", httpOnly: true, sameSite: "lax", secure, maxAge: sessionDuration,
  });
}

async function getLocalOwner() {
  const token = (await cookies()).get(cookieName)?.value;
  if (!token) return null;
  const [id, expires, signature, extra] = token.split(".");
  if (extra !== undefined || !id || !/^\d+$/.test(expires) || !signature ||
    Number(expires) <= Math.floor(Date.now() / 1000)) return null;
  const actual = Buffer.from(signature);
  const expected = Buffer.from(await sign(`${id}.${expires}`));
  return actual.length === expected.length && timingSafeEqual(actual, expected) ? id : null;
}

export async function getCurrentPractice(writable = false): Promise<Practice | null> {
  if (isSupabaseConfigured()) {
    const { data } = await (await supabaseAuth(writable)).getUser();
    return data.user ? getPracticeByOwner(data.user.id) : null;
  }
  const id = await getLocalOwner();
  return id ? getPracticeByOwner(id) : null;
}

export async function signUpPractice({ name, email, password, websiteUrl, notificationEmail }: {
  name: string; email: string; password: string; websiteUrl?: string; notificationEmail?: string;
}): Promise<{ practice: Practice | null; needsEmailConfirmation: boolean }> {
  const practiceName = name.trim();
  const loginEmail = email.trim().toLowerCase();
  if (!practiceName || practiceName.length > 120) throw new Error("Enter a practice name up to 120 characters.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(loginEmail) || loginEmail.length > 254) throw new Error("Enter a valid email address.");
  if (password.length < 8 || Buffer.byteLength(password, "utf8") > 72) {
    throw new Error("Use a password with at least 8 characters and at most 72 bytes.");
  }

  if (isSupabaseConfigured()) {
    const appUrl = process.env.NEXT_PUBLIC_APP_URL;
    const { data, error } = await (await supabaseAuth(true)).signUp({
      email: loginEmail, password,
      options: {
        data: { practice_name: practiceName, website_url: websiteUrl, notification_email: notificationEmail },
        emailRedirectTo: appUrl ? new URL("/auth/callback", appUrl).href : undefined,
      },
    });
    if (error) throw new Error(error.message);
    return {
      practice: data.session ? await getPracticeByOwner(data.session.user.id) : null,
      needsEmailConfirmation: !data.session,
    };
  }

  if (loginEmail === DEMO_LOGIN_EMAIL) throw new Error("An account with this email already exists.");
  const practice = await createLocalAccount(practiceName, loginEmail, await hash(password, 12), {
    website_url: websiteUrl, notification_email: notificationEmail,
  });
  await setLocalSession(practice.owner_id);
  return { practice, needsEmailConfirmation: false };
}

export async function signInPractice(email: string, password: string): Promise<Practice> {
  const loginEmail = email.trim().toLowerCase();
  if (isSupabaseConfigured()) {
    const { data, error } = await (await supabaseAuth(true)).signInWithPassword({ email: loginEmail, password });
    if (error) throw new Error(error.message);
    const practice = await getPracticeByOwner(data.user.id);
    if (!practice) throw new Error("This account has no practice.");
    return practice;
  }
  if (loginEmail === DEMO_LOGIN_EMAIL && password === DEMO_LOGIN_PASSWORD) return signInDemo();
  const account = await getLocalAccount(loginEmail);
  if (!account || Buffer.byteLength(password, "utf8") > 72 || !await compare(password, account.password_hash)) {
    throw new Error("Incorrect email or password.");
  }
  const practice = await getPracticeByOwner(account.id);
  if (!practice) throw new Error("This account has no practice.");
  await setLocalSession(practice.owner_id);
  return practice;
}

export async function signInDemo(): Promise<Practice> {
  if (isSupabaseConfigured()) throw new Error("Demo login is only available in local mode.");
  const practice = await getPracticeByOwner(DEMO_OWNER_ID);
  if (!practice) throw new Error("The demo practice is unavailable.");
  await setLocalSession(DEMO_OWNER_ID);
  return practice;
}

export async function confirmPracticeEmail(code: string) {
  if (!isSupabaseConfigured()) throw new Error("Email confirmation is not enabled.");
  const { error } = await (await supabaseAuth(true)).exchangeCodeForSession(code);
  if (error) throw new Error(error.message);
}

export async function signOutPractice() {
  if (isSupabaseConfigured()) {
    const { error } = await (await supabaseAuth(true)).signOut({ scope: "local" });
    if (error) throw new Error(error.message);
  } else {
    (await cookies()).delete(cookieName);
  }
}
