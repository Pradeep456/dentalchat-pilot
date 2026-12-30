"use client";

import Link from "next/link";
import { useEffect, type ReactNode } from "react";

function showCurrentSection() {
  const id = window.location.hash.slice(1);
  if (id) document.getElementById(id)?.scrollIntoView();
}

type SectionLinkProps = {
  href: `#${string}`;
  className?: string;
  children: ReactNode;
};

export function SectionLink({ href, ...props }: SectionLinkProps) {
  return (
    <Link {...props} href={href} onNavigate={(event) => {
      if (window.location.hash !== href) return;
      event.preventDefault();
      showCurrentSection();
    }} />
  );
}

export function SectionNav() {
  useEffect(() => {
    let frame: number;
    function restoreSection() {
      // Let the browser finish restoring the previous scroll position before following the fragment.
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(showCurrentSection);
    }
    restoreSection();
    window.addEventListener("hashchange", restoreSection);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("hashchange", restoreSection);
    };
  }, []);

  return (
    <nav aria-label="Main navigation">
      <SectionLink href="#features">Features</SectionLink>
      <SectionLink href="#demo">Live demo</SectionLink>
      <SectionLink href="#setup">How it works</SectionLink>
      <SectionLink href="#faq">FAQ</SectionLink>
    </nav>
  );
}
