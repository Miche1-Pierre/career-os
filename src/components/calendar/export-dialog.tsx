"use client";

import { CalendarArrowUp, Download, Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ICS_FILE_LABEL, ICS_FILE_NAME } from "@/lib/ics";

const DOWNLOAD_HREF = "/api/v1/calendar.ics?download=1";

function DownloadButton() {
  return (
    <Button variant="highlight" size="sm" asChild className="mt-2">
      <a href={DOWNLOAD_HREF} download={ICS_FILE_NAME}>
        <Download /> Télécharger le fichier
      </a>
    </Button>
  );
}

function Steps({ children }: { children: React.ReactNode }) {
  return <ol className="space-y-3">{children}</ol>;
}

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-highlight-50 text-xs font-semibold text-highlight-700 tabular-nums">{n}</span>
      <div className="min-w-0 pt-0.5 copy-sm text-foreground">{children}</div>
    </li>
  );
}

/** Shown in the steps: what the user clicks in the other app. */
const Ui = ({ children }: { children: React.ReactNode }) => <span className="font-medium">«&nbsp;{children}&nbsp;»</span>;

/**
 * « Ajouter à mon agenda »: Career OS's events as a file to import into Google Agenda, Outlook or Apple Calendrier,
 * with the steps of each app. The app runs on the user's computer, so the other apps cannot subscribe to it: the file
 * is a snapshot, imported again to update.
 */
export function ExportCalendarDialog() {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <CalendarArrowUp /> Ajouter à mon agenda
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Ajouter à mon agenda</DialogTitle>
          <DialogDescription>Retrouve tes entretiens, dates limites, relances et visites dans l’agenda que tu utilises déjà.</DialogDescription>
        </DialogHeader>
        <Tabs defaultValue="google">
          <TabsList className="w-full">
            <TabsTrigger value="google">Google</TabsTrigger>
            <TabsTrigger value="outlook">Outlook</TabsTrigger>
            <TabsTrigger value="apple">Apple</TabsTrigger>
            <TabsTrigger value="other">Autre</TabsTrigger>
          </TabsList>
          <TabsContent value="google" className="pt-3">
            <Steps>
              <Step n={1}>
                Télécharge le fichier de ton agenda Career OS.
                <DownloadButton />
              </Step>
              <Step n={2}>
                Sur ordinateur, ouvre Google Agenda, clique sur la roue dentée en haut à droite, puis sur <Ui>Paramètres</Ui>.
              </Step>
              <Step n={3}>
                Dans le menu de gauche, choisis <Ui>Importer et exporter</Ui>, puis <Ui>Sélectionner un fichier sur votre ordinateur</Ui>.
              </Step>
              <Step n={4}>
                Choisis le fichier {ICS_FILE_LABEL} que tu viens de télécharger, puis clique sur <Ui>Importer</Ui>.
              </Step>
            </Steps>
          </TabsContent>
          <TabsContent value="outlook" className="pt-3">
            <Steps>
              <Step n={1}>
                Télécharge le fichier de ton agenda Career OS.
                <DownloadButton />
              </Step>
              <Step n={2}>
                Ouvre Outlook dans ton navigateur, puis va dans <Ui>Calendrier</Ui>.
              </Step>
              <Step n={3}>
                Clique sur <Ui>Ajouter un calendrier</Ui>, puis sur <Ui>Charger à partir d’un fichier</Ui>.
              </Step>
              <Step n={4}>
                Choisis le fichier {ICS_FILE_LABEL} et l’agenda où l’ajouter, puis clique sur <Ui>Importer</Ui>.
              </Step>
            </Steps>
            <p className="mt-3 copy-xs text-muted-foreground">Avec l’application Outlook installée sur ton ordinateur, il suffit souvent d’ouvrir le fichier téléchargé.</p>
          </TabsContent>
          <TabsContent value="apple" className="pt-3">
            <Steps>
              <Step n={1}>
                Télécharge le fichier de ton agenda Career OS.
                <DownloadButton />
              </Step>
              <Step n={2}>
                Sur ton Mac, ouvre le fichier : Calendrier se lance tout seul. Tu peux aussi passer par <Ui>Fichier</Ui>, puis <Ui>Importer</Ui>.
              </Step>
              <Step n={3}>
                Choisis l’agenda où ajouter les événements, puis valide.
              </Step>
            </Steps>
            <p className="mt-3 copy-xs text-muted-foreground">Sur iPhone : envoie-toi le fichier par e-mail, ouvre-le, puis touche <Ui>Tout ajouter</Ui>.</p>
          </TabsContent>
          <TabsContent value="other" className="pt-3">
            <Steps>
              <Step n={1}>
                Télécharge le fichier de ton agenda Career OS.
                <DownloadButton />
              </Step>
              <Step n={2}>
                Dans ton application d’agenda, cherche <Ui>Importer</Ui> (souvent dans le menu Fichier ou dans les paramètres) et choisis le fichier {ICS_FILE_LABEL}.
              </Step>
            </Steps>
            <p className="mt-3 copy-xs text-muted-foreground">La plupart des agendas ouvrent aussi ce fichier en double-cliquant dessus.</p>
          </TabsContent>
        </Tabs>
        <div className="flex gap-2 rounded-xl bg-muted-background px-3 py-2.5 copy-xs text-muted-foreground">
          <Info className="mt-0.5 size-3.5 shrink-0" />
          <div className="space-y-1">
            <p>C’est une photo de ton agenda Career OS à cet instant : ce que tu ajoutes ensuite n’y apparaîtra pas tout seul. Pour mettre à jour, télécharge à nouveau le fichier et importe-le.</p>
            <p>Astuce : importe-le dans un agenda à part (par exemple « Career OS »). Pour le mettre à jour, tu pourras supprimer cet agenda et importer le nouveau fichier.</p>
            <p>Pour un seul entretien, utilise plutôt le bouton « Ajouter à mon agenda » à côté de l’événement.</p>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
