import "@fontsource/atkinson-hyperlegible-next/400.css";
import "@fontsource/atkinson-hyperlegible-next/500.css";
import "@fontsource/atkinson-hyperlegible-next/700.css";
import "@fontsource/atkinson-hyperlegible-mono/400.css";
import "@fontsource/atkinson-hyperlegible-mono/500.css";
import "./globals.css";
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { UnsavedNotice } from "../components/keep.tsx";
import { LeftRoundNotice } from "../components/left-round.tsx";
import { SiteHeader } from "../components/site-header.tsx";
import { thisServersExaminer } from "../lib/examiner.ts";
import { THEME_SCRIPT } from "../lib/settings.ts";

export const metadata: Metadata = {
  title: "Sparq",
  description: "Defend one claim in English. The examiner asks one question at a time.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // The theme script changes data-theme before React starts, so the attribute may differ from the server's.
    // data-examiner says which examiner this server has, for tools that must not play a round with the model
    // (scripts/shoot.mjs). It changes nothing on the page.
    <html lang="en" data-theme="light" data-examiner={thisServersExaminer()} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        <div className="page">
          <SiteHeader />
          <main>
            <UnsavedNotice />
            <LeftRoundNotice />
            {children}
          </main>
        </div>
      </body>
    </html>
  );
}
