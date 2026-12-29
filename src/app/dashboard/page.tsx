import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { Dashboard } from "@/components/dashboard/dashboard";
import { getCurrentPractice } from "@/lib/auth";

export const metadata: Metadata = { title: "Practice Dashboard | DentalChat Pilot" };

async function PracticeDashboard() {
  await connection();
  const practice = await getCurrentPractice();
  if (!practice) redirect("/login");
  return <Dashboard initialPractice={practice} />;
}

export default function DashboardPage() {
  return (
    <Suspense fallback={<main className="site-frame dash-main"><p role="status">Loading your dashboard…</p></main>}>
      <PracticeDashboard />
    </Suspense>
  );
}
