"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useTheme } from "next-themes";
import { Monitor, Moon, RotateCcw, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FormField } from "@/components/app/fields";
import { useAppearance } from "@/components/app/theme-provider";
import { useAction } from "@/hooks/use-action";
import { updateSettingsAction } from "@/app/actions/settings";
import { OPPORTUNITY_TYPES } from "@/lib/constants";
import type { AppSettings } from "@/lib/settings-schema";
import { ACCENTS, FONTS, TEXT_SIZES, accentSwatch, type AccentKey, type FontKey, type TextSizeKey } from "@/lib/appearance";
import { addBusinessDays, addDays, formatISODate } from "@/lib/dates";
import { useAppData } from "@/components/app/app-data";
import { SettingsCard } from "./settings-shell";
import { LanguagePicker } from "@/components/app/language-picker";
import { ChoiceGroup, SettingGroup, SettingRow, SwitchRow, UnitInput, useSyncedState, useUnit } from "./setting-row";
import { cn } from "@/lib/utils";

function SaveButton({ onClick, pending, dirty }: { onClick: () => void; pending: boolean; dirty: boolean }) {
  const t = useTranslations("common");
  return (
    <Button onClick={onClick} disabled={pending || !dirty}>
      {t("save")}
    </Button>
  );
}

const TIMEZONES = ["Europe/Paris", "Europe/Zurich", "Europe/Berlin", "Europe/London", "Europe/Brussels", "Europe/Madrid", "America/Montreal", "America/New_York", "America/Los_Angeles", "Asia/Singapore", "Asia/Tokyo", "UTC"];

export function GeneralSettings({ value }: { value: AppSettings["general"] }) {
  const t = useTranslations("settings");
  const { run, pending } = useAction();
  // Synced with the saved value: choosing a language also changes the date format and refreshes the page, and the
  // form must show that new format rather than offer to save the old one back.
  const [v, setV] = useSyncedState(value);
  // The language is saved on its own by the picker (it refreshes the page): never send a stale one back.
  const dirty = JSON.stringify({ ...v, language: value.language }) !== JSON.stringify(value);
  return (
    <>
    <SettingsCard title={t("general.languageTitle")} description={t("general.languageDescription")}>
      <LanguagePicker />
    </SettingsCard>
    <SettingsCard title={t("general.title")} footer={<SaveButton pending={pending} dirty={dirty} onClick={() => run(() => updateSettingsAction("general", { ...v, language: value.language }), { success: t("saved") })} />}>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label={t("general.userName")} hint={t("general.userNameHint")}>
          <Input value={v.userName} onChange={(e) => setV({ ...v, userName: e.target.value })} />
        </FormField>
        <FormField label={t("general.timezone")} hint={t("general.timezoneHint")}>
          <Select value={v.timezone} onValueChange={(tz) => setV({ ...v, timezone: tz })}>
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[...new Set([v.timezone, ...TIMEZONES])].map((tz) => (
                <SelectItem key={tz} value={tz}>
                  {tz}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
        <FormField label={t("general.dateFormat")}>
          <Select value={v.dateLocale} onValueChange={(l) => setV({ ...v, dateLocale: l })}>
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[
                ["en-GB", "29/09/2026 · 29 Sept 2026"],
                ["fr-FR", "29/09/2026 · 29 sept. 2026"],
                ["en-US", "09/29/2026 · Sep 29, 2026"],
                ["de-CH", "29.09.2026 · 29. Sept. 2026"],
              ].map(([k, l]) => (
                <SelectItem key={k} value={k}>
                  {l}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
        <FormField label={t("general.weekStart")}>
          <Select value={String(v.weekStartsOn)} onValueChange={(d) => setV({ ...v, weekStartsOn: Number(d) })}>
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="1">{t("general.monday")}</SelectItem>
              <SelectItem value="0">{t("general.sunday")}</SelectItem>
            </SelectContent>
          </Select>
        </FormField>
        <FormField label={t("general.currency")} hint={t("general.currencyHint")}>
          <Input value={v.currency} onChange={(e) => setV({ ...v, currency: e.target.value.toUpperCase() })} />
        </FormField>
      </div>
    </SettingsCard>
    </>
  );
}

// ---------------------------------------------------------------------------
// Apparence
// ---------------------------------------------------------------------------

const FONT_FAMILY: Record<FontKey, string> = {
  standard: "var(--font-geist-sans), sans-serif",
  readable: '"Atkinson Hyperlegible Next Variable", sans-serif',
  dyslexic: '"OpenDyslexic", sans-serif',
};

const TEXT_SIZE_PREVIEW: Record<TextSizeKey, string> = { normal: "text-[15px]", large: "text-[18px]", xlarge: "text-[21px]" };

/** A few real pieces of the interface, drawn with the current choices (they apply everywhere at once). */
function AppearancePreview() {
  const t = useTranslations("settings.appearance.preview");
  return (
    <div aria-hidden className="pointer-events-none rounded-2xl border border-border bg-background p-4 select-none">
      <p className="heading-base text-foreground">{t("title")}</p>
      <p className="mt-0.5 copy-sm text-muted-foreground">{t("subtitle")}</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <span className="inline-flex h-5 items-center gap-1.5 rounded-lg bg-highlight-50 px-1.5 text-xs font-medium text-highlight-700">
          <span className="size-1.5 rounded-full bg-highlight-500" />
          {t("status")}
        </span>
        <span className="copy-xs text-highlight-600 underline underline-offset-2">{t("link")}</span>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button variant="highlight" size="sm" tabIndex={-1}>
          {t("primary")}
        </Button>
        <Button variant="outline" size="sm" tabIndex={-1}>
          {t("secondary")}
        </Button>
      </div>
    </div>
  );
}

export function AppearanceSettings() {
  const t = useTranslations("settings.appearance");
  const { theme, setTheme } = useTheme();
  const { prefs, update, reset, system } = useAppearance();
  const contrast = prefs.contrast ?? system.prefersMoreContrast;
  const themes = [
    { value: "light", label: t("light"), icon: <Sun className="size-5" /> },
    { value: "dark", label: t("dark"), icon: <Moon className="size-5" /> },
    { value: "system", label: t("system"), icon: <Monitor className="size-5" /> },
  ] as const;
  return (
    <SettingsCard
      title={t("title")}
      description={t("description")}
      footer={
        <Button variant="ghost" onClick={() => (reset(), setTheme("system"))}>
          <RotateCcw /> {t("reset")}
        </Button>
      }
    >
      <AppearancePreview />

      <SettingGroup title={t("theme")}>
        <ChoiceGroup label={t("theme")} value={(theme ?? "system") as "light" | "dark" | "system"} onChange={setTheme} options={themes} className="@sm:grid-cols-3" itemClassName="flex-row justify-start gap-3 @sm:flex-col @sm:justify-center @sm:gap-1.5" />
      </SettingGroup>

      <SettingGroup title={t("accent")} description={t("accentDescription")}>
        <div role="radiogroup" aria-label={t("accent")} className="flex flex-wrap gap-2">
          {ACCENTS.map((a) => {
            const active = prefs.accent === a.key;
            return (
              <button
                key={a.key}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => update({ accent: a.key as AccentKey })}
                className={cn(
                  "flex items-center gap-2 rounded-xl border py-1.5 pr-3 pl-1.5 text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  active ? "border-foreground/40 bg-selected text-foreground" : "border-border text-muted-foreground hover:bg-hover hover:text-foreground",
                )}
              >
                <span className={cn("size-6 rounded-full ring-2 ring-offset-2 ring-offset-background", active ? "ring-foreground/50" : "ring-transparent")} style={{ background: accentSwatch(a) }} />
                {t(`accents.${a.key as AccentKey}`)}
              </button>
            );
          })}
        </div>
      </SettingGroup>

      <SettingGroup title={t("font")}>
        <ChoiceGroup
          label={t("font")}
          value={prefs.font}
          onChange={(font) => update({ font })}
          className="sm:grid-cols-3"
          itemClassName="items-start text-left"
          options={FONTS.map((f) => ({
            value: f.key,
            label: t(`fonts.${f.key}.label`),
            description: t(`fonts.${f.key}.description`),
            icon: (
              <span className="text-2xl leading-none text-foreground" style={{ fontFamily: FONT_FAMILY[f.key] }}>
                {/* i18n-ignore: glyph sample, the same in every language */}
                Aa 1l
              </span>
            ),
          }))}
        />
      </SettingGroup>

      <SettingGroup title={t("textSize")}>
        <ChoiceGroup
          label={t("textSize")}
          value={prefs.textSize}
          onChange={(textSize) => update({ textSize })}
          className="@sm:grid-cols-3"
          itemClassName="flex-row justify-start gap-3 @sm:flex-col @sm:justify-center @sm:gap-1.5"
          options={TEXT_SIZES.map((s) => ({ value: s.key, label: t(`textSizes.${s.key}`), icon: <span className={cn("leading-none font-semibold text-foreground", TEXT_SIZE_PREVIEW[s.key])}>Aa</span> }))}
        />
      </SettingGroup>

      <div className="divide-y divide-separator border-t border-separator">
        <SwitchRow
          label={t("contrast")}
          hint={prefs.contrast === undefined && system.prefersMoreContrast ? t("contrastAuto") : t("contrastHint")}
          checked={contrast}
          onCheckedChange={(b) => update({ contrast: b })}
        />
        <SwitchRow
          label={t("motion")}
          hint={system.prefersReducedMotion ? t("motionAuto") : t("motionHint")}
          checked={system.prefersReducedMotion || !!prefs.reduceMotion}
          disabled={system.prefersReducedMotion}
          onCheckedChange={(b) => update({ reduceMotion: b })}
        />
      </div>
    </SettingsCard>
  );
}

// ---------------------------------------------------------------------------
// Relances
// ---------------------------------------------------------------------------

type DayCount = "calendar" | "business" | "business-fr";

export function FollowUpSettings({ value }: { value: AppSettings["followUp"] }) {
  const t = useTranslations("settings");
  const tl = useTranslations("labels");
  const unit = useUnit();
  const dayUnit = (n: number) => unit("day", n);
  const { run, pending } = useAction();
  const { today, dateLocale } = useAppData();
  const [v, setV] = useState(value);
  const dirty = JSON.stringify(v) !== JSON.stringify(value);
  const dayCount: DayCount = !v.businessDays ? "calendar" : v.holidays === "FR" ? "business-fr" : "business";
  const example = v.defaultDays.JOB > 0 ? (v.businessDays ? addBusinessDays(today, v.defaultDays.JOB, { holidays: v.holidays }) : addDays(today, v.defaultDays.JOB)) : null;
  const set = (patch: Partial<AppSettings["followUp"]>) => setV({ ...v, ...patch });
  return (
    <SettingsCard
      title={t("followUp.title")}
      description={t("followUp.description")}
      footer={<SaveButton pending={pending} dirty={dirty} onClick={() => run(() => updateSettingsAction("followUp", v), { success: t("saved") })} />}
    >
      <SettingGroup title={t("followUp.first")} description={t("followUp.firstDescription")}>
        <div className="grid gap-x-6 gap-y-3 @md:grid-cols-2">
          {OPPORTUNITY_TYPES.map((type) => (
            <label key={type} className="flex items-center justify-between gap-3">
              <span className="label-sm text-foreground">{tl(`opportunityType.${type}`)}</span>
              <UnitInput value={v.defaultDays[type]} unit={dayUnit(v.defaultDays[type])} onChange={(n) => set({ defaultDays: { ...v.defaultDays, [type]: n } })} />
            </label>
          ))}
        </div>
      </SettingGroup>

      <SettingGroup title={t("followUp.dayCount")}>
        <ChoiceGroup<DayCount>
          label={t("followUp.dayCount")}
          value={dayCount}
          onChange={(d) => set({ businessDays: d !== "calendar", holidays: d === "business" ? "NONE" : "FR" })}
          className="@md:grid-cols-3"
          options={[
            { value: "calendar", label: t("followUp.calendar") },
            { value: "business", label: t("followUp.business") },
            { value: "business-fr", label: t("followUp.businessFr") },
          ]}
        />
        {example && (
          <p className="rounded-lg bg-muted-background px-3 py-2 copy-xs text-muted-foreground">
            {t.rich("followUp.example", { date: formatISODate(example, "long", dateLocale), b: (c) => <span className="font-medium text-foreground">{c}</span> })}
          </p>
        )}
      </SettingGroup>

      <SettingGroup title={t("followUp.other")}>
        <div className="divide-y divide-separator">
          <SettingRow label={t("followUp.recruiter")}>
            <UnitInput label={t("followUp.recruiterLabel")} value={v.recruiterDays} unit={dayUnit(v.recruiterDays)} onChange={(n) => set({ recruiterDays: n })} />
          </SettingRow>
          <SettingRow label={t("followUp.postInterview")}>
            <UnitInput label={t("followUp.postInterviewLabel")} value={v.postInterviewDays} unit={dayUnit(v.postInterviewDays)} onChange={(n) => set({ postInterviewDays: n })} />
          </SettingRow>
          <SettingRow label={t("followUp.waiting")} hint={t("followUp.waitingHint")}>
            <UnitInput label={t("followUp.waitingLabel")} value={v.waitingThresholdDays} unit={dayUnit(v.waitingThresholdDays)} onChange={(n) => set({ waitingThresholdDays: n })} />
          </SettingRow>
        </div>
      </SettingGroup>

      <SettingGroup title={t("followUp.ghost")} description={t("followUp.ghostDescription")}>
        <div className="divide-y divide-separator">
          <SettingRow label={t("followUp.after")}>
            <UnitInput label={t("followUp.maxFollowUpsLabel")} value={v.maxFollowUps} min={1} max={20} unit={unit("followUp", v.maxFollowUps)} onChange={(n) => set({ maxFollowUps: n })} />
          </SettingRow>
          <SettingRow label={t("followUp.silentFor")}>
            <UnitInput label={t("followUp.silentLabel")} value={v.ghostAfterDays} unit={dayUnit(v.ghostAfterDays)} onChange={(n) => set({ ghostAfterDays: n })} />
          </SettingRow>
        </div>
      </SettingGroup>

      <div className="divide-y divide-separator border-t border-separator">
        <SwitchRow label={t("followUp.autoSchedule")} checked={v.autoScheduleOnApply} onCheckedChange={(b) => set({ autoScheduleOnApply: b })} />
        <SwitchRow label={t("followUp.moveStage")} hint={t("followUp.moveStageHint")} checked={v.moveToFollowUpStage} onCheckedChange={(b) => set({ moveToFollowUpStage: b })} />
      </div>
    </SettingsCard>
  );
}
