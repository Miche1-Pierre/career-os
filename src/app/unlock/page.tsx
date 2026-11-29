import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { UnlockForm } from "./unlock-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("app.unlock");
  return { title: t("metaTitle") };
}

export default async function UnlockPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  const t = await getTranslations("app.unlock");
  return (
    <div className="flex min-h-svh items-center justify-center bg-app-background p-4">
      <div className="w-full max-w-sm rounded-2xl border bg-card p-6 shadow-sm">
        <div className="mb-4 flex items-center gap-2">
          <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-sm font-bold text-primary-foreground">C</span>
          {/* i18n-ignore: product name */}
          <span className="font-semibold">Career OS</span>
        </div>
        <p className="mb-4 text-sm text-muted-foreground">{t("intro")}</p>
        <UnlockForm next={next ?? "/today"} />
      </div>
    </div>
  );
}
