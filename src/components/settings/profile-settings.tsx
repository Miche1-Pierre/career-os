"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ArrowDown, ArrowUp, Boxes, CodeXml, FileUp, FolderInput, GraduationCap, Languages, MoreHorizontal, Pencil, Plus, ScrollText, ShieldCheck, Sparkles, Tag, Trash2, Wrench, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { FormField, NumberInput } from "@/components/app/fields";
import { Flag } from "@/components/app/flag";
import { useAction } from "@/hooks/use-action";
import { skillIconsAction, updateSettingsAction } from "@/app/actions/settings";
import type { AppSettings } from "@/lib/settings-schema";

import { languageFlag } from "@/lib/language-flags";
import { categoryIcon, flattenSkillGroups, groupSkills, isOtherGroup, otherGroup, sameSkillGroup, skillCategories, type SkillCategoryIcon, type SkillGroup } from "@/lib/skills";
import type { SkillIcon } from "@/server/skill-icons";
import type { DocumentCard } from "@/server/services/documents";
import { SettingsCard } from "./settings-shell";
import { CvImportDialog } from "./cv-import-dialog";
import { CertificationsEditor, MyDocuments } from "./profile-documents";
import { cn } from "@/lib/utils";

type Profile = AppSettings["profile"];

const CATEGORY_ICONS: Record<SkillCategoryIcon, React.ComponentType<{ className?: string }>> = {
  ai: Sparkles,
  code: CodeXml,
  product: Boxes,
  infra: ShieldCheck,
  tools: Wrench,
  regulatory: ScrollText,
  other: Tag,
};

function luminance(hex: string) {
  const n = Number.parseInt(hex, 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Brand mark of a technology; near-black brands follow the text color so they stay visible in dark mode. */
export function BrandIcon({ icon, className }: { icon: SkillIcon; className?: string }) {
  const dark = luminance(icon.hex) < 0.06;
  return (
    <svg viewBox="0 0 24 24" role="img" aria-label={icon.title} className={cn("size-3.5 shrink-0", className)} fill={dark ? "currentColor" : `#${icon.hex}`}>
      <path d={icon.path} />
    </svg>
  );
}

/** Profile page: identity, skills arranged by category (with brand icons), languages, education, certifications, search criteria and the user's documents. */
export function ProfileSettings({ value, icons: initialIcons, documents, maxUploadMb }: { value: Profile; icons: Record<string, SkillIcon>; documents: DocumentCard[]; maxUploadMb: number }) {
  const t = useTranslations("settings.profile");
  const tc = useTranslations("common");
  const tl = useTranslations("labels.profileField");
  const locale = useLocale();
  const { run, pending } = useAction();
  const initial = useMemo(() => ({ ...value, skillGroups: groupSkills(value.skills, value.skillGroups, { locale }) }), [value, locale]);
  const [v, setV] = useState<Profile>(initial);
  const [icons, setIcons] = useState(initialIcons);
  const [importing, setImporting] = useState(false);
  const dirty = JSON.stringify(v) !== JSON.stringify(initial);

  const groups = useMemo(() => groupSkills(v.skills, v.skillGroups, { keepEmpty: true, locale }), [v.skills, v.skillGroups, locale]);
  const setGroups = (next: SkillGroup[]) => setV((p) => ({ ...p, skillGroups: next, skills: flattenSkillGroups(next) }));

  // Look up the brand icon of skills added in the editor.
  const asked = useRef(new Set(Object.keys(initialIcons)));
  useEffect(() => {
    const missing = v.skills.filter((s) => !asked.current.has(s));
    if (!missing.length) return;
    missing.forEach((s) => asked.current.add(s));
    const t = setTimeout(() => {
      void skillIconsAction(missing).then((res) => res.ok && setIcons((cur) => ({ ...cur, ...res.data })));
    }, 300);
    return () => clearTimeout(t);
  }, [v.skills]);

  const save = (next: Profile = v) => {
    const cleaned = {
      ...next,
      skillGroups: next.skillGroups.filter((g) => g.skills.length > 0),
      // A certification row left without a name is dropped rather than refused.
      certifications: next.certifications.map((c) => ({ ...c, name: c.name.trim() })).filter((c) => c.name),
    };
    run(() => updateSettingsAction("profile", cleaned), { success: t("saved") });
  };
  const saveButton = (
    <Button onClick={() => save()} disabled={pending || !dirty}>
      {tc("save")}
    </Button>
  );
  const list = (key: "languages" | "targetRoles" | "targetDomains" | "preferredLocations" | "dealBreakers", placeholder: string) => (
    <FormField label={tl(key)}>
      <ChipsInput value={v[key]} onChange={(items) => setV({ ...v, [key]: items })} placeholder={placeholder} />
    </FormField>
  );

  return (
    <>
      <SettingsCard
        title={t("title")}
        description={t("description")}
        footer={
          <>
            {dirty && <span className="mr-auto self-center text-xs text-muted-foreground">{t("unsaved")}</span>}
            {saveButton}
          </>
        }
      >
        <div className="@container">
          <div className="flex flex-col items-start gap-3 rounded-xl border border-border bg-background px-3 py-3 @lg:flex-row @lg:items-center @lg:justify-between">
            <p className="copy-sm text-muted-foreground">{t("cvIntro")}</p>
            <Button variant="outline" className="shrink-0 whitespace-nowrap" onClick={() => setImporting(true)}>
              <FileUp /> {t("importCv")}
            </Button>
          </div>
        </div>
        <div className="grid gap-4 @md:grid-cols-[minmax(0,1fr)_160px]">
          <FormField label={tl("fullName")}>
            <Input value={v.fullName} onChange={(e) => setV({ ...v, fullName: e.target.value })} />
          </FormField>
          <FormField label={tl("yearsOfExperience")}>
            <NumberInput value={v.yearsOfExperience} onChange={(n) => setV({ ...v, yearsOfExperience: n })} />
          </FormField>
          <div className="grid gap-4 @md:col-span-2 @md:grid-cols-3">
            <FormField label={tl("email")}>
              <Input type="email" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} placeholder={t("emailPlaceholder")} />
            </FormField>
            <FormField label={tl("phone")}>
              <Input value={v.phone} onChange={(e) => setV({ ...v, phone: e.target.value })} />
            </FormField>
            <FormField label={tl("location")}>
              <Input value={v.location} onChange={(e) => setV({ ...v, location: e.target.value })} placeholder={t("locationPlaceholder")} />
            </FormField>
          </div>
          <FormField label={tl("headline")} className="@md:col-span-2" hint={t("headlineHint")}>
            <Input value={v.headline} onChange={(e) => setV({ ...v, headline: e.target.value })} placeholder={t("headlinePlaceholder")} />
          </FormField>
          <FormField label={tl("summary")} className="@md:col-span-2" hint={t("summaryHint")}>
            <Textarea value={v.summary} onChange={(e) => setV({ ...v, summary: e.target.value })} rows={5} />
          </FormField>
        </div>
      </SettingsCard>

      <SettingsCard title={t("skillsTitle")} description={t("skillsDescription", { count: v.skills.length })} footer={saveButton}>
        <SkillsEditor groups={groups} icons={icons} onChange={setGroups} />
      </SettingsCard>

      <SettingsCard title={t("languagesTitle")} footer={saveButton}>
        <FormField label={tl("languages")}>
          <ChipsInput value={v.languages} onChange={(items) => setV({ ...v, languages: items })} placeholder={t("languagesPlaceholder")} icon={Languages} itemFlag={languageFlag} />
        </FormField>
        <FormField label={tl("education")}>
          <RowsInput value={v.education} onChange={(items) => setV({ ...v, education: items })} placeholder={t("educationPlaceholder")} icon={GraduationCap} />
        </FormField>
      </SettingsCard>

      <SettingsCard title={t("certificationsTitle")} description={t("certificationsDescription")} footer={saveButton}>
        <CertificationsEditor value={v.certifications} onChange={(certifications) => setV({ ...v, certifications })} documents={documents} />
      </SettingsCard>

      <SettingsCard title={t("searchTitle")} footer={saveButton}>
        <div className="grid gap-4 @xl:grid-cols-2">
          {list("targetRoles", t("rolesPlaceholder"))}
          {list("targetDomains", t("domainsPlaceholder"))}
          {list("preferredLocations", t("locationsPlaceholder"))}
          {list("dealBreakers", t("dealBreakersPlaceholder"))}
        </div>
      </SettingsCard>

      <SettingsCard title={t("documentsTitle")} description={t("documentsDescription")}>
        <MyDocuments documents={documents} maxUploadMb={maxUploadMb} />
      </SettingsCard>

      {importing && (
        <CvImportDialog
          open={importing}
          onOpenChange={setImporting}
          current={v}
          saving={pending}
          onApply={(next) => {
            // New skills from the CV land in their guessed category.
            const merged = { ...next, skillGroups: groupSkills(next.skills, v.skillGroups, { locale }) };
            setV(merged);
            run(() => updateSettingsAction("profile", merged), { success: t("updatedFromCv"), onSuccess: () => setImporting(false) });
          }}
        />
      )}
    </>
  );
}

function SkillsEditor({ groups, icons, onChange }: { groups: SkillGroup[]; icons: Record<string, SkillIcon>; onChange: (groups: SkillGroup[]) => void }) {
  const t = useTranslations("settings.profile.skills");
  const tc = useTranslations("common");
  const locale = useLocale();
  const [renaming, setRenaming] = useState<number | null>(null);
  const update = (i: number, g: SkillGroup) => onChange(groups.map((x, j) => (j === i ? g : x)));
  const exists = (skill: string) => groups.some((g) => g.skills.some((s) => s.toLowerCase() === skill.toLowerCase()));
  const move = (skill: string, from: number, to: number) =>
    onChange(groups.map((g, j) => (j === from ? { ...g, skills: g.skills.filter((s) => s !== skill) } : j === to ? { ...g, skills: [...g.skills, skill] } : g)));
  const swap = (i: number, j: number) => {
    const next = [...groups];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  // A removed category's skills go to "Autres" / "Other" (deleting that group removes them).
  const otherName = groups.find((x) => isOtherGroup(x.name))?.name ?? otherGroup(locale);
  const removeGroup = (i: number) => {
    const g = groups[i];
    const rest = groups.filter((_, j) => j !== i);
    if (isOtherGroup(g.name) || !g.skills.length) return onChange(rest);
    const k = rest.findIndex((x) => isOtherGroup(x.name));
    onChange(k >= 0 ? rest.map((x, j) => (j === k ? { ...x, skills: [...x.skills, ...g.skills] } : x)) : [...rest, { name: otherName, skills: g.skills }]);
  };
  const unusedDefaults = skillCategories(locale).map((c) => c.name).filter((n) => !groups.some((g) => sameSkillGroup(g.name, n)));

  return (
    <div className="space-y-5">
      {groups.map((g, i) => {
        const Icon = CATEGORY_ICONS[categoryIcon(g.name)];
        return (
          <div key={`${g.name}-${i}`} className="space-y-2">
            <div className="flex items-center gap-2">
              <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-muted-background text-muted-foreground">
                <Icon className="size-3.5" />
              </span>
              {renaming === i ? (
                <Input
                  autoFocus
                  defaultValue={g.name}
                  className="h-7 max-w-64 text-sm"
                  onBlur={(e) => {
                    const name = e.target.value.trim();
                    if (name) update(i, { ...g, name });
                    setRenaming(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                    if (e.key === "Escape") setRenaming(null);
                  }}
                />
              ) : (
                <h3 className="label-sm text-foreground">{g.name}</h3>
              )}
              <span className="text-xs text-faint tabular-nums">{g.skills.length}</span>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon-xs" className="ml-auto" aria-label={t("categoryActions", { name: g.name })}>
                    <MoreHorizontal />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={() => setRenaming(i)}>
                    <Pencil /> {t("rename")}
                  </DropdownMenuItem>
                  <DropdownMenuItem disabled={i === 0} onClick={() => swap(i, i - 1)}>
                    <ArrowUp /> {t("up")}
                  </DropdownMenuItem>
                  <DropdownMenuItem disabled={i === groups.length - 1} onClick={() => swap(i, i + 1)}>
                    <ArrowDown /> {t("down")}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem variant="destructive" onClick={() => removeGroup(i)}>
                    <Trash2 /> {isOtherGroup(g.name) && g.skills.length ? t("deleteWithSkills") : g.skills.length ? t("deleteMove", { other: otherName }) : tc("delete")}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {g.skills.map((s) => (
                <span key={s} className="group/chip inline-flex max-w-full items-center gap-1.5 rounded-lg border border-border bg-background py-1 pr-1 pl-2 text-sm shadow-xs">
                  {icons[s] ? <BrandIcon icon={icons[s]} /> : <span className="size-1.5 shrink-0 rounded-full bg-faint" aria-hidden />}
                  <span className="truncate">{s}</span>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button type="button" className="rounded p-0.5 text-faint opacity-60 hover:bg-hover hover:text-foreground group-hover/chip:opacity-100" aria-label={t("options", { name: s })}>
                        <MoreHorizontal className="size-3.5" />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start">
                      <DropdownMenuLabel className="max-w-56 truncate">{s}</DropdownMenuLabel>
                      {groups.length > 1 && (
                        <DropdownMenuSub>
                          <DropdownMenuSubTrigger>
                            <FolderInput /> {t("moveTo")}
                          </DropdownMenuSubTrigger>
                          <DropdownMenuSubContent>
                            {groups.map((t, j) =>
                              j === i ? null : (
                                <DropdownMenuItem key={`${t.name}-${j}`} onClick={() => move(s, i, j)}>
                                  {t.name}
                                </DropdownMenuItem>
                              ),
                            )}
                          </DropdownMenuSubContent>
                        </DropdownMenuSub>
                      )}
                      <DropdownMenuItem variant="destructive" onClick={() => update(i, { ...g, skills: g.skills.filter((x) => x !== s) })}>
                        <X /> {tc("remove")}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </span>
              ))}
              <AddInline placeholder={t("add")} onAdd={(items) => update(i, { ...g, skills: [...g.skills, ...items.filter((x) => !exists(x))] })} />
            </div>
          </div>
        );
      })}
      <div className="flex flex-wrap items-center gap-1.5 border-t border-separator pt-4">
        <span className="mr-1 text-xs text-muted-foreground">{t("newCategory")}</span>
        {unusedDefaults.map((n) => (
          <Button key={n} size="xs" variant="add" onClick={() => onChange([...groups, { name: n, skills: [] }])}>
            <Plus /> {n}
          </Button>
        ))}
        <AddInline placeholder={t("otherName")} onAdd={(items) => onChange([...groups, ...items.filter((n) => !groups.some((g) => g.name === n)).map((name) => ({ name, skills: [] }))])} />
      </div>
    </div>
  );
}

/** Small input that adds one or several items (comma or Enter separated). Looks like an « add » chip (accent tint,
 *  dashed accent border, +) until focused, then like a regular field. */
function AddInline({ placeholder, onAdd }: { placeholder: string; onAdd: (items: string[]) => void }) {
  const [text, setText] = useState("");
  const commit = () => {
    const items = text
      .split(/[,\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (items.length) onAdd(items);
    setText("");
  };
  return (
    <label className="group/add inline-flex h-8 w-36 cursor-text items-center gap-1 rounded-lg border border-dashed border-highlight-300 bg-highlight-50 px-2 text-highlight-700 transition-colors hover:border-highlight-400 focus-within:w-52 focus-within:border-solid focus-within:border-border-form-active focus-within:bg-field focus-within:text-foreground">
      <Plus className="size-3.5 shrink-0 text-highlight-600 group-focus-within/add:text-faint" aria-hidden />
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit();
          }
        }}
        onBlur={commit}
        placeholder={placeholder}
        className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-highlight-700 focus:placeholder:text-faint"
        aria-label={placeholder}
      />
    </label>
  );
}

/** Short items as removable chips, plus an inline input. */
function ChipsInput({
  value,
  onChange,
  placeholder,
  icon: Icon,
  itemFlag,
}: {
  value: string[];
  onChange: (items: string[]) => void;
  placeholder: string;
  icon?: React.ComponentType<{ className?: string }>;
  /** Country flag shown instead of the icon (a language's flag), when there is one. */
  itemFlag?: (item: string) => string | null;
}) {
  const t = useTranslations("settings.profile");
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {value.map((s) => (
        <span key={s} className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-border bg-background py-1 pr-1 pl-2 text-sm shadow-xs">
          {(() => {
            const flag = itemFlag?.(s);
            if (flag) return <Flag code={flag} className="h-3.5" />;
            return Icon ? <Icon className="size-3.5 shrink-0 text-muted-foreground" /> : null;
          })()}
          <span className="truncate">{s}</span>
          <button type="button" onClick={() => onChange(value.filter((x) => x !== s))} className="rounded p-0.5 text-faint hover:bg-hover hover:text-foreground" aria-label={t("removeItem", { name: s })}>
            <X className="size-3.5" />
          </button>
        </span>
      ))}
      <AddInline placeholder={placeholder} onAdd={(items) => onChange([...value, ...items.filter((x) => !value.includes(x))])} />
    </div>
  );
}

/** Long items (a degree, a certification) as rows. */
function RowsInput({ value, onChange, placeholder, icon: Icon }: { value: string[]; onChange: (items: string[]) => void; placeholder: string; icon: React.ComponentType<{ className?: string }> }) {
  const t = useTranslations("settings.profile");
  const [text, setText] = useState("");
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-background">
      {value.map((s, i) => (
        <div key={`${s}-${i}`} className="flex items-start gap-2.5 border-b border-separator px-3 py-2.5 text-sm">
          <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <input value={s} onChange={(e) => onChange(value.map((x, j) => (j === i ? e.target.value : x)))} onBlur={() => onChange(value.map((x) => x.trim()).filter(Boolean))} className="min-w-0 flex-1 bg-transparent outline-none" aria-label={t("item", { number: i + 1 })} />
          <button type="button" onClick={() => onChange(value.filter((_, j) => j !== i))} className="rounded p-0.5 text-faint hover:bg-hover hover:text-foreground" aria-label={t("removeItem", { name: s })}>
            <X className="size-3.5" />
          </button>
        </div>
      ))}
      {/* The « add » row: accent tint and + until focused, then a plain row to type in. */}
      <label className="group/add flex cursor-text items-center gap-2.5 bg-highlight-50 px-3 py-2 text-highlight-700 transition-colors focus-within:bg-background focus-within:text-foreground">
        <Plus className="size-4 shrink-0 text-highlight-600 group-focus-within/add:text-faint" aria-hidden />
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && text.trim()) {
              e.preventDefault();
              onChange([...value, text.trim()]);
              setText("");
            }
          }}
          placeholder={placeholder}
          className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-highlight-700 focus:placeholder:text-faint"
          aria-label={placeholder}
        />
      </label>
    </div>
  );
}
