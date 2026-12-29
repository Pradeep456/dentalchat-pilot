import type { Metadata } from "next";
import { AuthForm } from "@/components/auth-form";

export const metadata: Metadata = { title: "Practice Login | DentalChat Pilot" };

export default function Login() {
  return <AuthForm mode="login" />;
}
