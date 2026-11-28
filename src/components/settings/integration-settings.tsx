"use client";

import { SettingsCard } from "./settings-shell";
import { CodeBlock } from "./code-block";

/** Developer material, shown folded under « Options avancées » at the bottom of Données et sauvegardes. */
export function IntegrationSettings({ appUrl, protectedByToken }: { appUrl: string; protectedByToken: boolean }) {
  return (
    <>
      <SettingsCard title="Brancher un autre programme" description="Pour les personnes qui écrivent leurs propres scripts. Tu n'en as pas besoin pour utiliser Career OS.">
        <p className="copy-sm text-foreground">Adresse de l&apos;API :</p>
        <CodeBlock>{`${appUrl}/api/v1`}</CodeBlock>
        <p className="copy-xs text-muted-foreground">
          {protectedByToken ? "Un jeton d'accès protège cette installation : chaque programme doit l'envoyer avec ses demandes." : "Sans jeton d'accès, seuls les programmes de cet ordinateur peuvent s'y connecter."}{" "}
          <a href="/api/v1" target="_blank" rel="noreferrer" className="text-highlight-500 underline">
            Voir la liste des actions
          </a>
        </p>
        <p className="copy-sm text-foreground">Adresse pour Claude Code (serveur MCP) :</p>
        <CodeBlock>{`${appUrl}/api/mcp`}</CodeBlock>
      </SettingsCard>
      <SettingsCard title="Flux calendrier" description="Entretiens, dates limites et relances au format iCalendar. Importez le fichier, ou abonnez-vous depuis Google Agenda / Outlook quand l’application est accessible en ligne.">
        <CodeBlock>{`${appUrl}/api/v1/calendar.ics`}</CodeBlock>
      </SettingsCard>
    </>
  );
}
