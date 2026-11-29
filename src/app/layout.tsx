import type { Metadata, Viewport } from "next";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getTranslations } from "next-intl/server";
import { Geist, Geist_Mono } from "next/font/google";
import { AppearanceProvider, InlineScript, ThemeProvider } from "@/components/app/theme-provider";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "@/components/ui/sonner";
import { Heartbeat } from "@/components/app/heartbeat";
import { APPEARANCE_BOOT_SCRIPT } from "@/lib/appearance";
// Reading-friendly fonts offered in Paramètres → Apparence (SIL Open Font License, see THIRD_PARTY_NOTICES.md).
// Only declared here: the browser downloads them when the person picks one.
import "@fontsource-variable/atkinson-hyperlegible-next/wght.css";
import "@fontsource-variable/atkinson-hyperlegible-next/wght-italic.css";
import "@fontsource/opendyslexic/400.css";
import "@fontsource/opendyslexic/400-italic.css";
import "@fontsource/opendyslexic/700.css";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("app");
  return {
    title: { default: "Career OS", template: "%s · Career OS" },
    description: t("metaDescription"),
    applicationName: "Career OS",
  };
}

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#1a1918" },
  ],
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();
  return (
    <html lang={locale} suppressHydrationWarning className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <head>
        {/* Accent colour, font, text size, contrast and motion of this browser, set before the first paint. */}
        <InlineScript html={APPEARANCE_BOOT_SCRIPT} />
      </head>
      <body className="min-h-svh bg-background font-sans text-foreground">
        {/* Interface language (Paramètres → Général): messages come from src/i18n/request.ts. */}
        <NextIntlClientProvider>
        <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
          <AppearanceProvider>
            <TooltipProvider delayDuration={300}>
              {children}
              <Heartbeat />
              <Toaster closeButton position="bottom-right" />
            </TooltipProvider>
          </AppearanceProvider>
        </ThemeProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
