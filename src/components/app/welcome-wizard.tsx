"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { ArrowLeft, ArrowRight, BellRing, CheckCircle2, Files, Loader2, Sparkles, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CareerOsMark } from "@/components/app/logo";
import { PlaceInput } from "@/components/app/place-input";
import { AiProviderPicker } from "@/components/settings/ai-providers";
import { DocumentDropImport } from "@/components/documents/document-drop-import";
import { LanguagePicker } from "@/components/app/language-picker";
import { completeOnboardingAction } from "@/app/actions/settings";
import { saveOnboardingProgressAction } from "@/app/actions/onboarding";
import type { AiOverview } from "@/server/ai/overview";
import { ONBOARDING_STEPS, aboutProblems, addChip, looksLikeEmail, withDraft, type AboutProblem, type OnboardingDraft } from "@/lib/onboarding";
import { cn } from "@/lib/utils";

interface Props {
  /** Step to open (0 the first time; the step reached when the window was closed midway). */
  initialStep: number;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  location: string;
  targetRoles: string[];
  targetDomains: string[];
  preferredLocations: string[];
  /** Default follow-up delay, told (not asked) on the search step. */
  followUpDays: number;
  /** Documents already in Career OS (added before the window was closed, or a second welcome). */
  documentCount: number;
  /** Hosted on a server: the files are not kept « on this computer ». */
  remote: boolean;
  /** Largest file the documents step accepts. */
  maxUploadMb: number;
  ai: AiOverview;
}

const LAST = ONBOARDING_STEPS.length - 1;
/** Saving while typing waits for a short pause. */
const SAVE_DELAY_MS = 700;

function Chip({ label, onRemove }: { label: string; onRemove: () => void }) {
  const t = useTranslations("welcome");
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-highlight-50 py-0.5 pr-1 pl-2 text-xs text-highlight-700">
      {label}
      <button type="button" onClick={onRemove} aria-label={t("remove", { name: label })} className="flex size-4 items-center justify-center rounded-full hover:bg-highlight-100">
        <X className="size-3" />
      </button>
    </span>
  );
}

/**
 * A list typed as chips: Enter or a comma adds what was typed. Text left in the field is kept too (saved and added on
 * « Continuer »), without turning into a chip on blur: the layout would move under the pointer and swallow the click.
 */
function ChipsInput({
  value,
  onChange,
  draft,
  onDraft,
  placeholder,
  id,
  describedBy,
}: {
  value: string[];
  onChange: (v: string[]) => void;
  draft: string;
  onDraft: (text: string) => void;
  placeholder: string;
  id: string;
  describedBy?: string;
}) {
  const commit = () => {
    onChange(withDraft(value, draft));
    onDraft("");
  };
  return (
    <div className="flex min-h-9 flex-wrap items-center gap-1.5 rounded-lg border border-input bg-field px-2 py-1.5 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50">
      {value.map((v) => (
        <Chip key={v} label={v} onRemove={() => onChange(value.filter((x) => x !== v))} />
      ))}
      <input
        id={id}
        value={draft}
        aria-describedby={describedBy}
        onChange={(e) => onDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === ",") {
            e.preventDefault();
            commit();
          } else if (e.key === "Backspace" && !draft && value.length) onChange(value.slice(0, -1));
        }}
        placeholder={value.length ? "" : placeholder}
        enterKeyHint="enter"
        className="min-w-32 flex-1 bg-transparent py-0.5 text-sm outline-none placeholder:text-muted-foreground"
      />
    </div>
  );
}

function FieldError({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <p id={id} className="copy-xs text-destructive">
      {children}
    </p>
  );
}

export function WelcomeWizard(props: Props) {
  const t = useTranslations("welcome");
  const tc = useTranslations("common");
  const { maxUploadMb, followUpDays, remote } = props;
  const [step, setStep] = useState(Math.min(Math.max(props.initialStep, 0), LAST));
  const [aiState, setAiState] = useState<AiOverview>(props.ai);
  const activeAi = aiState.active === "none" ? null : aiState.providers[aiState.active];
  const aiReady = Boolean(activeAi?.available);
  const [pickAi, setPickAi] = useState(false);
  const [firstName, setFirstName] = useState(props.firstName);
  const [lastName, setLastName] = useState(props.lastName);
  const [email, setEmail] = useState(props.email);
  const [phone, setPhone] = useState(props.phone);
  const [location, setLocation] = useState(props.location);
  const [roles, setRoles] = useState(props.targetRoles);
  const [rolesDraft, setRolesDraft] = useState("");
  const [domains, setDomains] = useState(props.targetDomains);
  const [domainsDraft, setDomainsDraft] = useState("");
  const [places, setPlaces] = useState(props.preferredLocations);
  const [placeDraft, setPlaceDraft] = useState("");
  const [start, setStart] = useState<"empty" | "demo">("empty");
  const [docsAdded, setDocsAdded] = useState(0);
  /** Problems shown on the first step: after « Continuer », or when leaving the e-mail field. */
  const [problems, setProblems] = useState<AboutProblem[]>([]);
  const [pending, startTransition] = useTransition();

  const headingRef = useRef<HTMLHeadingElement>(null);
  const firstNameRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  /** Step whose title already got the focus (the first step focuses its first field instead). */
  const focusedStep = useRef<number | null>(step === 0 ? 0 : null);

  // Moving to another step puts the focus on its title: a screen reader reads where you are, Tab goes on from there.
  useEffect(() => {
    if (focusedStep.current === step) return;
    focusedStep.current = step;
    headingRef.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }, [step]);

  const draft = (): OnboardingDraft => ({
    firstName: firstName.trim(),
    lastName: lastName.trim(),
    // An address still being typed is not saved: it would come back half-written.
    email: !email.trim() || looksLikeEmail(email) ? email.trim() : undefined,
    phone: phone.trim(),
    location: location.trim(),
    targetRoles: withDraft(roles, rolesDraft),
    targetDomains: withDraft(domains, domainsDraft),
    preferredLocations: withDraft(places, placeDraft),
  });

  // Everything is saved as the person goes: closing the window midway reopens the welcome here, fields filled.
  const lastSaved = useRef(JSON.stringify({ step: props.initialStep, d: draft() }));
  const snapshot = JSON.stringify({ step, d: draft() });
  useEffect(() => {
    if (snapshot === lastSaved.current) return;
    const timer = setTimeout(() => {
      lastSaved.current = snapshot;
      const { step: s, d } = JSON.parse(snapshot) as { step: number; d: OnboardingDraft };
      void saveOnboardingProgressAction({ step: ONBOARDING_STEPS[s], draft: d }).catch(() => undefined);
    }, SAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [snapshot]);

  const goTo = (next: number) => setStep(Math.min(Math.max(next, 0), LAST));

  const next = () => {
    if (step === 0) {
      const found = aboutProblems({ firstName, email });
      setProblems(found);
      if (found.length) {
        (found[0] === "firstNameMissing" ? firstNameRef : emailRef).current?.focus();
        return;
      }
    }
    if (step === 1) {
      // What was typed without pressing Enter is kept.
      setRoles(withDraft(roles, rolesDraft));
      setRolesDraft("");
      setDomains(withDraft(domains, domainsDraft));
      setDomainsDraft("");
      setPlaces(withDraft(places, placeDraft));
      setPlaceDraft("");
    }
    goTo(step + 1);
  };

  const finish = () =>
    startTransition(async () => {
      const result = await completeOnboardingAction({ ...draft(), loadDemo: start === "demo" });
      if (result && !result.ok) toast.error(result.error);
    });

  const firstNameError = problems.includes("firstNameMissing") && !firstName.trim();
  const emailError = problems.includes("emailInvalid") && Boolean(email.trim()) && !looksLikeEmail(email);
  const hasDocuments = props.documentCount + docsAdded > 0;

  return (
    <div className="flex min-h-svh justify-center bg-app-background px-3 py-4 sm:items-start sm:px-4 sm:pt-[8vh] sm:pb-10">
      <div className="relative isolate w-full max-w-xl">
        <div aria-hidden className="composer-halo pointer-events-none absolute -inset-1 -z-10 rounded-[30px] opacity-40 blur-xl" />
        <main className="rounded-3xl border border-border bg-background p-5 shadow-lg sm:p-8">
          <div className="flex items-center gap-2.5">
            <CareerOsMark className="h-[20px]" />
            {/* i18n-ignore: product name */}
            <span className="heading-sm text-foreground">Career OS</span>
            {/* The app in their language, from any step. */}
            <LanguagePicker size="sm" className="ml-auto" />
          </div>
          <div className="mt-5 mb-7 space-y-2">
            <p className="label-xs text-muted-foreground">{t("stepCount", { step: step + 1, total: ONBOARDING_STEPS.length })}</p>
            <div className="flex gap-1.5" aria-hidden>
              {ONBOARDING_STEPS.map((s, i) => (
                <div key={s} className={cn("h-1 flex-1 rounded-full transition-colors", i <= step ? "bg-highlight-500" : "bg-muted")} />
              ))}
            </div>
          </div>

          {step === 0 && (
            <div
              className="space-y-5"
              // Enter in a field goes on, like a form (the place suggestions keep their own Enter).
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.defaultPrevented && e.target instanceof HTMLInputElement) {
                  e.preventDefault();
                  next();
                }
              }}
            >
              <div className="space-y-1.5">
                <h1 ref={headingRef} tabIndex={-1} className="heading-2xl text-foreground outline-none">
                  {t("title")}
                </h1>
                <p className="copy-sm text-muted-foreground">{t("intro")}</p>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="w-first">{t("firstName")}</Label>
                  <Input
                    ref={firstNameRef}
                    id="w-first"
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    placeholder={t("firstNamePlaceholder")}
                    autoFocus={step === 0}
                    autoComplete="given-name"
                    aria-invalid={firstNameError}
                    aria-describedby={firstNameError ? "w-first-error" : undefined}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="w-last">{t("lastName")}</Label>
                  <Input id="w-last" value={lastName} onChange={(e) => setLastName(e.target.value)} placeholder={t("lastNamePlaceholder")} autoComplete="family-name" />
                </div>
                {firstNameError && (
                  <div className="sm:col-span-2">
                    <FieldError id="w-first-error">{t("firstNameMissing")}</FieldError>
                  </div>
                )}
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="w-email">{t("email")}</Label>
                  <Input
                    ref={emailRef}
                    id="w-email"
                    type="email"
                    inputMode="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    onBlur={() => email.trim() && !looksLikeEmail(email) && setProblems((p) => (p.includes("emailInvalid") ? p : [...p, "emailInvalid"]))}
                    placeholder={t("emailPlaceholder")}
                    autoComplete="email"
                    aria-invalid={emailError}
                    aria-describedby={emailError ? "w-email-error" : undefined}
                  />
                  {emailError && <FieldError id="w-email-error">{t("emailInvalid")}</FieldError>}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="w-phone">{t("phone")}</Label>
                  <Input id="w-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder={t("phonePlaceholder")} autoComplete="tel" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="w-city">{t("city")}</Label>
                  <PlaceInput id="w-city" mode="city" value={location} onChange={setLocation} onSelect={(p) => setLocation([p.city ?? p.title, p.country].filter(Boolean).join(", "))} placeholder={t("cityPlaceholder")} />
                </div>
              </div>
            </div>
          )}

          {step === 1 && (
            <div className="space-y-5">
              <div className="space-y-1.5">
                <h2 ref={headingRef} tabIndex={-1} className="heading-xl text-foreground outline-none">
                  {t("searchTitle")}
                </h2>
                <p className="copy-sm text-muted-foreground">{t("searchIntro")}</p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="w-roles">{t("roles")}</Label>
                <ChipsInput id="w-roles" value={roles} onChange={setRoles} draft={rolesDraft} onDraft={setRolesDraft} placeholder={t("rolesPlaceholder")} describedBy="w-chips-hint" />
                <p id="w-chips-hint" className="copy-xs text-muted-foreground">
                  {t("chipsHint")}
                </p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="w-domains">{t("domains")}</Label>
                <ChipsInput id="w-domains" value={domains} onChange={setDomains} draft={domainsDraft} onDraft={setDomainsDraft} placeholder={t("domainsPlaceholder")} describedBy="w-chips-hint" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="w-places">{t("places")}</Label>
                <PlaceInput
                  id="w-places"
                  mode="city"
                  value={placeDraft}
                  onChange={setPlaceDraft}
                  clearOnSelect
                  onSelect={(p) => setPlaces(addChip(places, p.city ?? p.title))}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && placeDraft.trim()) {
                      e.preventDefault();
                      setPlaces(withDraft(places, placeDraft));
                      setPlaceDraft("");
                    }
                  }}
                  placeholder={t("placesPlaceholder")}
                />
                {places.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {places.map((p) => (
                      <Chip key={p} label={p} onRemove={() => setPlaces(places.filter((x) => x !== p))} />
                    ))}
                  </div>
                )}
              </div>
              <p className="flex items-start gap-2 rounded-xl bg-muted-background px-3 py-2.5 copy-xs text-muted-foreground">
                <BellRing className="mt-0.5 size-3.5 shrink-0 text-highlight-500" aria-hidden />
                {t("followUpNote", { count: followUpDays })}
              </p>
            </div>
          )}

          {/* Kept mounted (hidden on other steps) so files still being added keep their result list. */}
          <div className={cn("space-y-5", step !== 2 && "hidden")}>
            <div className="space-y-1.5">
              <h2 ref={step === 2 ? headingRef : undefined} tabIndex={-1} className="flex items-center gap-2 heading-xl text-foreground outline-none">
                <Files className="size-5 text-highlight-500" aria-hidden /> {t("documentsTitle")}
              </h2>
              <p className="copy-sm text-muted-foreground">
                {t("documentsIntro")} {remote ? t("documentsWhereRemote") : t("documentsWhere")}
              </p>
            </div>
            {props.documentCount > 0 && (
              <p className="flex items-center gap-2 copy-sm text-success-700">
                <CheckCircle2 className="size-4 shrink-0" aria-hidden /> {t("documentsAlready", { count: props.documentCount })}
              </p>
            )}
            <DocumentDropImport maxUploadMb={maxUploadMb} onAdded={(n) => setDocsAdded((c) => c + n)} />
          </div>

          {step === 3 && (
            <div className="space-y-6">
              <h2 ref={headingRef} tabIndex={-1} className="heading-xl text-foreground outline-none">
                {firstName.trim() ? t("readyNamed", { name: firstName.trim() }) : t("ready")}
              </h2>

              <section className="space-y-3 rounded-2xl bg-muted-background p-4" aria-labelledby="w-ai-title">
                <div className="flex items-start gap-2.5">
                  <Sparkles className="mt-0.5 size-4 shrink-0 text-highlight-500" aria-hidden />
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <h3 id="w-ai-title" className="heading-sm text-foreground">
                      {aiReady && activeAi ? t("aiReady", { name: activeAi.label }) : t("aiOptional")}
                    </h3>
                    <p className="copy-xs text-muted-foreground">{aiReady ? t("aiReadyText") : t("aiOptionalText")}</p>
                  </div>
                  {aiReady && !pickAi && (
                    <Button size="sm" variant="ghost-secondary" onClick={() => setPickAi(true)}>
                      {t("change")}
                    </Button>
                  )}
                </div>
                {!aiReady && !pickAi && (
                  <Button variant="outline" size="sm" onClick={() => setPickAi(true)}>
                    <Sparkles /> {t("aiChoose")}
                  </Button>
                )}
                {pickAi && (
                  <div className="space-y-2">
                    <AiProviderPicker initial={aiState} compact onChange={setAiState} />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="copy-xs text-muted-foreground">{t("aiLaterText")}</p>
                      <Button size="sm" variant="ghost-secondary" onClick={() => setPickAi(false)}>
                        {aiReady ? tc("close") : t("aiLater")}
                      </Button>
                    </div>
                  </div>
                )}
              </section>

              <section className="space-y-2" aria-labelledby="w-start-title">
                <h3 id="w-start-title" className="heading-sm text-foreground">
                  {t("startTitle")}
                </h3>
                <div role="radiogroup" aria-labelledby="w-start-title" className="grid gap-2 sm:grid-cols-2">
                  {(
                    [
                      ["empty", t("emptyTitle"), t("emptyText")],
                      ["demo", t("demoTitle"), t("demoText")],
                    ] as const
                  ).map(([value, title, text]) => (
                    <button
                      key={value}
                      type="button"
                      role="radio"
                      aria-checked={start === value}
                      onClick={() => setStart(value)}
                      onKeyDown={(e) => {
                        if (e.key === "ArrowDown" || e.key === "ArrowRight" || e.key === "ArrowUp" || e.key === "ArrowLeft") {
                          e.preventDefault();
                          const other = value === "empty" ? "demo" : "empty";
                          setStart(other);
                          (e.currentTarget.parentElement?.querySelector(`[data-value="${other}"]`) as HTMLElement | null)?.focus();
                        }
                      }}
                      data-value={value}
                      tabIndex={start === value ? 0 : -1}
                      className={cn(
                        "flex items-start gap-2.5 rounded-2xl border p-3.5 text-left transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                        start === value ? "border-highlight-500 bg-highlight-50/60 dark:bg-highlight-950/30" : "border-border hover:bg-hover",
                      )}
                    >
                      <span className={cn("mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border", start === value ? "border-highlight-500" : "border-border-form")} aria-hidden>
                        {start === value && <span className="size-2 rounded-full bg-highlight-500" />}
                      </span>
                      <span className="min-w-0">
                        <span className="block text-sm font-medium text-foreground">{title}</span>
                        <span className="mt-0.5 block text-xs text-muted-foreground">{text}</span>
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            </div>
          )}

          <div className="mt-8 flex items-center justify-between gap-2">
            <Button variant="ghost" onClick={() => goTo(step - 1)} disabled={pending} className={cn(step === 0 && "invisible")} aria-hidden={step === 0} tabIndex={step === 0 ? -1 : undefined}>
              <ArrowLeft /> {tc("back")}
            </Button>
            {step < LAST ? (
              step === 2 && !hasDocuments ? (
                // Nothing to add yet: the way on says so plainly.
                <Button variant="outline" onClick={next}>
                  {t("skipDocuments")} <ArrowRight />
                </Button>
              ) : (
                <Button variant="highlight" onClick={next}>
                  {tc("continue")} <ArrowRight />
                </Button>
              )
            ) : (
              <Button variant="highlight" onClick={finish} disabled={pending}>
                {pending && <Loader2 className="animate-spin" />} {t("open")}
              </Button>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
