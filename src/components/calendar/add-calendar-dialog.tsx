"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, FileUp, Link2, Lock, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { FormField } from "@/components/app/fields";
import { CALENDAR_MAX_BYTES, nextCalendarColor } from "@/lib/calendar-sync";
import type { CalendarSourceView } from "@/server/services/calendar-sources";
import { ColorSwatches } from "./color-swatches";

const Ui = ({ children }: { children: React.ReactNode }) => <span className="font-medium text-foreground">«&nbsp;{children}&nbsp;»</span>;

/** One « where do I find the address? » section (native disclosure: no height animation to measure). */
function Help({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <details className="group border-b border-separator last:border-b-0">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 py-2.5 text-sm font-medium text-foreground [&::-webkit-details-marker]:hidden">
        {title}
        <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>
      <div className="space-y-1 pb-3 copy-sm text-muted-foreground">{children}</div>
    </details>
  );
}

const added = (c: CalendarSourceView) =>
  c.eventCount === 0 ? `« ${c.name} » est ajouté. Il est vide pour l’instant.` : c.eventCount === 1 ? `« ${c.name} » est ajouté : 1 événement.` : `« ${c.name} » est ajouté : ${c.eventCount} événements.`;

/**
 * « Ajouter un agenda »: the private address of an existing calendar (refreshed on its own) or a calendar file
 * (copied once). Name and color are optional: the calendar's own name and a free color are used otherwise.
 */
export function AddCalendarDialog({ open, onOpenChange, usedColors }: { open: boolean; onOpenChange: (open: boolean) => void; usedColors: string[] }) {
  const router = useRouter();
  const [mode, setMode] = useState<"url" | "file">("url");
  const [url, setUrl] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState("");
  const [color, setColor] = useState(() => nextCalendarColor(usedColors));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const reset = () => {
    setUrl("");
    setFile(null);
    setName("");
    setError(null);
    setColor(nextCalendarColor(usedColors));
  };
  const close = (next: boolean) => {
    if (!next && busy) return;
    onOpenChange(next);
    if (!next) reset();
  };
  const finish = (calendar: CalendarSourceView) => {
    toast.success(added(calendar));
    onOpenChange(false);
    reset();
  };

  /**
   * Both ways go through the REST route, in the request body: a Server Action's arguments are written to the
   * development server's log, and the address is a secret.
   */
  const send = async (body: BodyInit, headers: HeadersInit | undefined, fallback: string) => {
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/v1/calendars", { method: "POST", body, headers });
      const json = (await res.json().catch(() => null)) as { data?: CalendarSourceView; error?: { message?: string } } | null;
      if (!res.ok || !json?.data) {
        setError(json?.error?.message ?? fallback);
        return;
      }
      finish(json.data);
      router.refresh();
    } catch {
      setError(fallback);
    } finally {
      setBusy(false);
    }
  };

  const submitUrl = () => {
    if (!url.trim()) {
      setError("Colle l’adresse de ton agenda.");
      return;
    }
    void send(JSON.stringify({ url, name: name.trim() || null, color }), { "content-type": "application/json" }, "Cet agenda n’a pas pu être lu. Réessaie dans un instant.");
  };

  const submitFile = () => {
    if (!file) {
      setError("Choisis le fichier de ton agenda.");
      return;
    }
    if (file.size > CALENDAR_MAX_BYTES) {
      setError("Cet agenda est trop gros pour être affiché ici.");
      return;
    }
    const body = new FormData();
    body.set("file", file);
    if (name.trim()) body.set("name", name.trim());
    body.set("color", color);
    void send(body, undefined, "Ce fichier n’a pas pu être lu.");
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Ajouter un agenda</DialogTitle>
          <DialogDescription>Tes autres rendez-vous s’affichent à côté de tes candidatures, en lecture seule. Rien ne change dans ton agenda d’origine.</DialogDescription>
        </DialogHeader>
        <Tabs
          value={mode}
          onValueChange={(v) => {
            setMode(v as "url" | "file");
            setError(null);
          }}
        >
          <TabsList className="w-full">
            <TabsTrigger value="url">
              <Link2 /> Avec son adresse
            </TabsTrigger>
            <TabsTrigger value="file">
              <FileUp /> Avec un fichier
            </TabsTrigger>
          </TabsList>
          <TabsContent value="url" className="space-y-3 pt-3">
            <div className="surface px-3">
              <Help title="Où trouver l’adresse dans Google Agenda ?">
                  <p>
                    Sur ordinateur, ouvre Google Agenda, puis la roue dentée et <Ui>Paramètres</Ui>. À gauche, clique sur ton agenda sous <Ui>Paramètres de mes agendas</Ui>.
                  </p>
                  <p>
                    Dans <Ui>Intégrer l’agenda</Ui>, copie <Ui>Adresse secrète au format iCal</Ui>.
                  </p>
              </Help>
              <Help title="Où la trouver dans Outlook ?">
                  <p>
                    Dans Outlook sur le web, ouvre <Ui>Paramètres</Ui>, <Ui>Calendrier</Ui>, puis <Ui>Calendriers partagés</Ui>.
                  </p>
                  <p>
                    Sous <Ui>Publier un calendrier</Ui>, choisis ton agenda et <Ui>Peut afficher tous les détails</Ui>, clique sur <Ui>Publier</Ui>, puis copie le lien ICS.
                  </p>
              </Help>
              <Help title="Où la trouver dans Apple Calendrier ?">
                  <p>Sur ton Mac ou sur iCloud.com, clique sur le bouton de partage à côté de ton agenda.</p>
                  <p>
                    Coche <Ui>Calendrier public</Ui>, puis copie le lien (il commence par webcal://, c’est normal).
                  </p>
              </Help>
            </div>
            <FormField label="Adresse de l’agenda" htmlFor="calendar-url">
              <Input
                id="calendar-url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && submitUrl()}
                placeholder="https://… ou webcal://…"
                autoComplete="off"
                spellCheck={false}
                inputMode="url"
              />
            </FormField>
            <p className="flex gap-2 copy-xs text-muted-foreground">
              <Lock className="mt-0.5 size-3.5 shrink-0" />
              <span>Cette adresse est privée : quiconque l’a peut lire ton agenda. Career OS la garde sur ton ordinateur et ne l’affiche plus en entier. L’agenda se met à jour tout seul.</span>
            </p>
          </TabsContent>
          <TabsContent value="file" className="space-y-3 pt-3">
            <p className="copy-sm text-muted-foreground">
              Un fichier exporté depuis un autre agenda (il finit par .ics), ou reçu par e-mail. Ses événements sont copiés une fois : ils ne se mettent pas à jour ensuite.
            </p>
            <input
              ref={fileInput}
              type="file"
              accept=".ics,.ical,.icalendar,text/calendar"
              className="sr-only"
              tabIndex={-1}
              onChange={(e) => {
                setFile(e.target.files?.[0] ?? null);
                setError(null);
              }}
            />
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => fileInput.current?.click()}>
                <FileUp /> Choisir un fichier
              </Button>
              <span className="min-w-0 truncate copy-sm text-muted-foreground">{file ? file.name : "Aucun fichier choisi"}</span>
            </div>
          </TabsContent>
        </Tabs>
        <div className="grid gap-3">
          <FormField label="Nom (facultatif)" htmlFor="calendar-name" hint="Sinon, Career OS reprend le nom de l’agenda.">
            <Input id="calendar-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Perso, Sport, Cours…" />
          </FormField>
          <FormField label="Couleur">
            <ColorSwatches value={color} onChange={setColor} />
          </FormField>
        </div>
        {error && (
          <p role="alert" className="flex gap-2 rounded-xl bg-warning-50 px-3 py-2 copy-sm text-warning-700">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" />
            <span>{error}</span>
          </p>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={() => close(false)} disabled={busy}>
            Annuler
          </Button>
          <Button variant="highlight" onClick={() => (mode === "url" ? submitUrl() : submitFile())} disabled={busy}>
            {busy ? "Lecture de l’agenda…" : "Ajouter l’agenda"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
