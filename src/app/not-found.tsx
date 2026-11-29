import Link from "next/link";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  const t = useTranslations("app.notFound");
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-3 px-6 py-24 text-center">
      <p className="text-5xl font-semibold tracking-tight text-muted-foreground">404</p>
      <h1 className="heading-xl text-foreground">{t("title")}</h1>
      <p className="text-sm text-muted-foreground">{t("text")}</p>
      <Button asChild>
        <Link href="/today">{t("back")}</Link>
      </Button>
    </div>
  );
}
