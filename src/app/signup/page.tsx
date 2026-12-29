import type { Metadata } from "next";
import { AuthForm } from "@/components/auth-form";

export const metadata: Metadata = { title: "Practice Sign Up | DentalChat Pilot" };

export default function Signup() {
  return <AuthForm mode="signup" />;
}
