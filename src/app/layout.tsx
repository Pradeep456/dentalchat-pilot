import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";

const dmSans = localFont({ src: "./dm-sans.woff2", weight: "400 800", display: "swap" });

export const metadata: Metadata = {
  title: "DentalChat Pilot",
  description: "A website chatbot for dental practices.",
  icons: { icon: "/pilot-mark.svg" },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className={`${dmSans.className} min-h-full flex flex-col`}>{children}</body>
    </html>
  );
}
