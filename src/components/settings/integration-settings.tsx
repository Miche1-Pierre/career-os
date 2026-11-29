"use client";

import { useTranslations } from "next-intl";
import { SettingsCard } from "./settings-shell";
import { CodeBlock } from "./code-block";

/** Developer material, shown folded under « Options avancées » at the bottom of Données et sauvegardes. */
export function IntegrationSettings({ appUrl, protectedByToken }: { appUrl: string; protectedByToken: boolean }) {
  const t = useTranslations("settings.integrations");
  return (
    <>
      <SettingsCard title={t("title")} description={t("description")}>
        <p className="copy-sm text-foreground">{t("apiAddress")}</p>
        <CodeBlock>{`${appUrl}/api/v1`}</CodeBlock>
        <p className="copy-xs text-muted-foreground">
          {protectedByToken ? t("protected") : t("local")}{" "}
          <a href="/api/v1" target="_blank" rel="noreferrer" className="text-highlight-500 underline">
            {t("actions")}
          </a>
        </p>
        <p className="copy-sm text-foreground">{t("mcpAddress")}</p>
        <CodeBlock>{`${appUrl}/api/mcp`}</CodeBlock>
      </SettingsCard>
    </>
  );
}
