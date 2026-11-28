"use client";

import { SettingsCard } from "./settings-shell";
import { CodeBlock } from "./code-block";

export function IntegrationSettings({ appUrl, protectedByToken }: { appUrl: string; protectedByToken: boolean }) {
  const auth = protectedByToken ? ' -H "Authorization: Bearer $CAREER_OS_TOKEN"' : "";
  return (
    <>
      <SettingsCard title="API REST" description="Les mêmes services que l’interface, pour des scripts, une CLI, une extension de navigateur ou une application mobile.">
        <p className="text-sm">
          URL de base : <code className="rounded bg-muted px-1 font-mono text-xs break-all">{appUrl}/api/v1</code> — index sur{" "}
          <a href="/api/v1" target="_blank" rel="noreferrer" className="text-primary underline">
            /api/v1
          </a>
          .
        </p>
        <CodeBlock>{`# Capturer n’importe quoi dans « À trier » (ce qu’appellerait une extension de navigateur)\ncurl -X POST ${appUrl}/api/v1/capture${auth} \\\n  -H "Content-Type: application/json" \\\n  -d '{"url":"https://…","analyze":true}'\n\n# Les actions du jour\ncurl ${appUrl}/api/v1/today${auth}`}</CodeBlock>
        <p className="text-xs text-muted-foreground">{protectedByToken ? "APP_ACCESS_TOKEN est défini : les clients doivent l’envoyer comme jeton Bearer." : "Aucun jeton d’accès : l’API n’est joignable que depuis cet ordinateur (127.0.0.1). Définissez APP_ACCESS_TOKEN avant d’exposer l’application."}</p>
      </SettingsCard>
      <SettingsCard title="Serveur MCP" description="Point d’accès Streamable HTTP utilisé par Claude Code (voir IA et Claude).">
        <CodeBlock>{`${appUrl}/api/mcp`}</CodeBlock>
      </SettingsCard>
      <SettingsCard title="Flux calendrier" description="Entretiens, dates limites et relances au format iCalendar. Importez le fichier, ou abonnez-vous depuis Google Agenda / Outlook quand l’application est accessible en ligne.">
        <CodeBlock>{`${appUrl}/api/v1/calendar.ics`}</CodeBlock>
      </SettingsCard>
      <SettingsCard title="Prochainement" description="L’architecture est prête pour ces évolutions ; aucune n’est nécessaire.">
        <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
          <li>Extension de navigateur « Ajouter à Career OS » → POST /api/v1/capture avec l’URL, le titre et le texte de la page.</li>
          <li>Import Gmail / Outlook → e-mails dans « À trier », analysés en actions proposées (toujours confirmées par vous).</li>
          <li>Notifications par e-mail / Telegram / Discord → des canaux abonnés aux mêmes événements.</li>
          <li>CLI (career today, career add…) → fine surcouche de cette API REST.</li>
        </ul>
      </SettingsCard>
    </>
  );
}
