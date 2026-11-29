/**
 * Application settings (stored in the `settings` table, one row per section, merged with these defaults).
 * Client-safe: used by the settings UI for validation and defaults.
 */
import { z } from "zod";
import type { Locale } from "@/i18n/locales";
import { DOCUMENT_KINDS, OPPORTUNITY_TYPES, TASK_KINDS, type OpportunityType } from "./constants";
import { profileSchema } from "./schemas";

const days = (value: number) => z.number().int().min(0).max(365).default(value);

export const generalSettingsSchema = z.object({
  /** Interface language; absent until the person chooses (first launch: the browser's languages decide). */
  language: z.enum(["fr", "en"]).optional(),
  userName: z.string().trim().max(100).default(""),
  timezone: z.string().max(60).default("Europe/Paris"),
  dateLocale: z.string().max(20).default("fr-FR"),
  weekStartsOn: z.number().int().min(0).max(6).default(1),
  currency: z.string().max(10).default("EUR"),
});

export const followUpSettingsSchema = z.object({
  defaultDays: z
    .object({
      JOB: days(7),
      INTERNSHIP: days(7),
      ALTERNANCE: days(7),
      VIE: days(7),
      FORMATION: days(14),
      PHD: days(10),
      PROGRAM: days(14),
      OTHER: days(7),
    })
    .prefault({}),
  /** Count only business days (weekends + public holidays skipped). */
  businessDays: z.boolean().default(false),
  holidays: z.enum(["FR", "NONE"]).default("FR"),
  /** Interval when the source is a recruiter who contacted you. */
  recruiterDays: days(5),
  /** Follow-up scheduled after an interview is marked as done. */
  postInterviewDays: days(5),
  /** After this many unanswered follow-ups, suggest marking the application as ghosted. */
  maxFollowUps: z.number().int().min(1).max(20).default(3),
  ghostAfterDays: days(30),
  /** "Waiting" section threshold (days since application without response). */
  waitingThresholdDays: days(7),
  /** Move a JOB application from "Applied" to "Followed up" when a follow-up is logged. */
  moveToFollowUpStage: z.boolean().default(true),
  autoScheduleOnApply: z.boolean().default(true),
});

export const aiSettingsSchema = z.object({
  /** Override of AI_MODEL (empty = env / provider default). */
  model: z.string().max(100).default(""),
  effort: z.enum(["", "low", "medium", "high", "xhigh", "max"]).default(""),
  outputLanguage: z.enum(["fr", "en", "auto"]).default("fr"),
  /** Model of the in-app chat: "" = CHAT_MODEL or Sonnet (faster, uses less quota); "opus" is more careful on long tasks. */
  chatModel: z.enum(["", "sonnet", "opus"]).default(""),
  /** Analyze captures automatically after Quick Import. */
  autoAnalyzeCaptures: z.boolean().default(true),
});

export const RULE_KEYS = [
  "interview_prep_task",
  "post_interview_thanks",
  "deadline_urgent",
  "missing_documents",
  "ghost_suggestion",
  "offer_decision",
  "stale_interview",
] as const;
export type RuleKey = (typeof RULE_KEYS)[number];
// The rules' titles and descriptions are in messages (settings.automation.rules).

const ruleSchema = (enabled: boolean, daysValue: number) =>
  z.object({ enabled: z.boolean().default(enabled), days: days(daysValue) }).prefault({});

export const automationSettingsSchema = z.object({
  interview_prep_task: ruleSchema(true, 1),
  post_interview_thanks: ruleSchema(true, 1),
  deadline_urgent: ruleSchema(true, 3),
  missing_documents: ruleSchema(true, 7),
  ghost_suggestion: ruleSchema(true, 0),
  offer_decision: ruleSchema(true, 7),
  stale_interview: ruleSchema(true, 1),
});

export const checklistTemplateItemSchema = z.object({
  title: z.string().trim().min(1).max(300),
  kind: z.enum(TASK_KINDS).default("CHECKLIST"),
  /** doc:<KIND> auto-completes when a document of that role is attached; status:APPLIED when submitted; followup on first follow-up. */
  autoRule: z.string().max(100).nullable().default(null),
  /** Only add the item when this details field is filled (e.g. details.languageRequirement). */
  when: z.string().max(100).nullable().default(null),
});
export type ChecklistTemplateItem = z.infer<typeof checklistTemplateItemSchema>;

const item = (title: string, kind: z.infer<typeof checklistTemplateItemSchema>["kind"], autoRule: string | null = null, when: string | null = null) => ({
  title,
  kind,
  autoRule,
  when,
});

/** Titles of the default checklist steps, per language (the steps themselves are the same). */
type ChecklistWords = Record<
  | "readPosting" | "researchCompany" | "chooseCv" | "writeLetter" | "send" | "followUp" | "prepareInterview" | "schoolRhythm" | "vieEligibility"
  | "eligibility" | "letter" | "transcripts" | "recommendation" | "languageCert" | "readTopic" | "contactSupervisor" | "researchLetter" | "recommendations",
  string
>;

const CHECKLIST_WORDS: Record<Locale, ChecklistWords> = {
  // i18n-ignore-start: French content of the default checklists (one language's data; the English one follows)
  fr: {
    readPosting: "Lire la fiche de poste",
    researchCompany: "Se renseigner sur l’entreprise",
    chooseCv: "Choisir le CV",
    writeLetter: "Rédiger la lettre de motivation",
    send: "Envoyer la candidature",
    followUp: "Relancer",
    prepareInterview: "Préparer l’entretien",
    schoolRhythm: "Vérifier la compatibilité avec l’école et le rythme",
    vieEligibility: "Vérifier l’éligibilité au VIE (Business France)",
    eligibility: "Vérifier l’éligibilité et les prérequis",
    letter: "Lettre de motivation",
    transcripts: "Relevés de notes",
    recommendation: "Lettre de recommandation",
    languageCert: "Certificat de langue",
    readTopic: "Lire le sujet de recherche et les publications du labo",
    contactSupervisor: "Contacter le directeur de thèse",
    researchLetter: "Projet de recherche / lettre de motivation",
    recommendations: "Lettres de recommandation",
  },
  // i18n-ignore-end
  en: {
    readPosting: "Read the job posting",
    researchCompany: "Look into the company",
    chooseCv: "Choose the CV",
    writeLetter: "Write the cover letter",
    send: "Send the application",
    followUp: "Send a follow-up",
    prepareInterview: "Prepare for the interview",
    schoolRhythm: "Check it fits your school and its schedule",
    vieEligibility: "Check your VIE eligibility (Business France)",
    eligibility: "Check eligibility and prerequisites",
    letter: "Cover letter",
    transcripts: "Academic transcripts",
    recommendation: "Letter of recommendation",
    languageCert: "Language test certificate",
    readTopic: "Read the research topic and the lab's publications",
    contactSupervisor: "Contact the thesis supervisor",
    researchLetter: "Research proposal / cover letter",
    recommendations: "Letters of recommendation",
  },
};

function buildChecklists(w: ChecklistWords): Record<OpportunityType, ChecklistTemplateItem[]> {
  const job = [
    item(w.readPosting, "CHECKLIST"),
    item(w.researchCompany, "CHECKLIST"),
    item(w.chooseCv, "DOCUMENT", "doc:CV"),
    item(w.writeLetter, "DOCUMENT", "doc:COVER_LETTER"),
    item(w.send, "CHECKLIST", "status:APPLIED"),
    item(w.followUp, "FOLLOW_UP", "followup"),
    item(w.prepareInterview, "PREPARATION", "interview"),
  ];
  const education = [
    item(w.eligibility, "CHECKLIST"),
    item(w.chooseCv, "DOCUMENT", "doc:CV"),
    item(w.letter, "DOCUMENT", "doc:COVER_LETTER"),
    item(w.transcripts, "DOCUMENT", "doc:TRANSCRIPT"),
    item(w.recommendation, "DOCUMENT", "doc:RECOMMENDATION"),
    item(w.languageCert, "DOCUMENT", "doc:LANGUAGE_CERT", "details.languageRequirement"),
    item(w.send, "CHECKLIST", "status:APPLIED"),
  ];
  return {
    JOB: job,
    INTERNSHIP: job,
    ALTERNANCE: [...job.slice(0, 4), item(w.schoolRhythm, "CHECKLIST"), ...job.slice(4)],
    VIE: [...job.slice(0, 4), item(w.vieEligibility, "CHECKLIST"), ...job.slice(4)],
    FORMATION: education,
    PHD: [
      item(w.readTopic, "CHECKLIST"),
      item(w.contactSupervisor, "CHECKLIST"),
      item(w.chooseCv, "DOCUMENT", "doc:CV"),
      item(w.researchLetter, "DOCUMENT", "doc:COVER_LETTER"),
      item(w.transcripts, "DOCUMENT", "doc:TRANSCRIPT"),
      item(w.recommendations, "DOCUMENT", "doc:RECOMMENDATION"),
      item(w.send, "CHECKLIST", "status:APPLIED"),
    ],
    PROGRAM: education,
    OTHER: [item(w.chooseCv, "DOCUMENT", "doc:CV"), item(w.send, "CHECKLIST", "status:APPLIED")],
  };
}

const CHECKLISTS: Record<Locale, Record<OpportunityType, ChecklistTemplateItem[]>> = { fr: buildChecklists(CHECKLIST_WORDS.fr), en: buildChecklists(CHECKLIST_WORDS.en) };

/** Default checklist templates in the given language (created for a new user in the language they chose). */
export function defaultChecklists(locale: Locale): Record<OpportunityType, ChecklistTemplateItem[]> {
  return CHECKLISTS[locale];
}

/** French defaults: the schema default when nothing is stored (kept for code without a language at hand). */
export const DEFAULT_CHECKLISTS: Record<OpportunityType, ChecklistTemplateItem[]> = CHECKLISTS.fr;

export const templatesSettingsSchema = z.object(
  Object.fromEntries(
    OPPORTUNITY_TYPES.map((t) => [t, z.array(checklistTemplateItemSchema).max(50).default(DEFAULT_CHECKLISTS[t])]),
  ) as Record<OpportunityType, z.ZodDefault<z.ZodArray<typeof checklistTemplateItemSchema>>>,
);

export const emailTemplateSchema = z.object({
  id: z.string().max(60),
  name: z.string().trim().min(1).max(120),
  language: z.enum(["fr", "en"]).default("fr"),
  purpose: z.enum(["FOLLOW_UP", "THANK_YOU", "NETWORKING", "WITHDRAW", "APPLICATION", "LINKEDIN", "SPONTANEOUS", "OTHER"]).default("OTHER"),
  subject: z.string().max(300),
  body: z.string().max(10_000),
});
export type EmailTemplate = z.infer<typeof emailTemplateSchema>;

/** English templates: one text, named in the interface language (`EN_NAMES`, `FR_NAMES`). */
const EN_TEMPLATES = {
  "follow-up-en": {
    purpose: "FOLLOW_UP",
    subject: "Following up on my application: {{title}}",
    body:
      "Hello {{contactFirstName}},\n\nI hope you are well. I am following up on my application for the {{title}} position at {{organization}}, submitted on {{appliedDate}}.\n\nI remain very interested in the role and would be glad to discuss it at your convenience.\n\nBest regards,\n{{userName}}",
  },
  "thank-you-en": {
    purpose: "THANK_YOU",
    subject: "Thank you: {{title}}",
    body:
      "Hello {{contactFirstName}},\n\nThank you for your time today. Our conversation strengthened my interest in the {{title}} role at {{organization}}.\n\nPlease let me know if you need anything else from me.\n\nBest regards,\n{{userName}}",
  },
  "program-follow-up-en": {
    purpose: "FOLLOW_UP",
    subject: "Application: {{title}}",
    body:
      "Dear Admissions Team,\n\nI submitted my application for the {{title}} programme ({{organization}}) on {{appliedDate}}. I would like to check that my file is complete and to know when decisions are expected.\n\nThank you in advance.\n\nKind regards,\n{{userName}}",
  },
  "application-en": {
    purpose: "APPLICATION",
    subject: "Application: {{title}}",
    body:
      "Hello {{contactFirstName}},\n\nPlease find attached my application for the {{title}} position at {{organization}}.\n\n{{headline}}: I would be glad to discuss how I can contribute to the team.\n\nBest regards,\n{{userName}}",
  },
  "linkedin-en": {
    purpose: "LINKEDIN",
    subject: "",
    body: "Hi {{contactFirstName}}, I'm interested in the {{title}} role at {{organization}}. {{headline}}: would you have a few minutes to talk? Best, {{userName}}",
  },
  "spontaneous-en": {
    purpose: "SPONTANEOUS",
    subject: "Open application: {{organization}}",
    body:
      "Hello {{contactFirstName}},\n\n{{headline}}: I have been following your work at {{organization}} with interest, and I would like to offer my application to join your team. Please find my CV attached.\n\nWould you be available for a short conversation?\n\nBest regards,\n{{userName}}",
  },
} satisfies Record<string, Pick<EmailTemplate, "purpose" | "subject" | "body">>;
type EnTemplateId = keyof typeof EN_TEMPLATES;

const english = (id: EnTemplateId, name: string): EmailTemplate => ({ id, name, language: "en", ...EN_TEMPLATES[id] });

const EN_NAMES: Record<EnTemplateId, string> = {
  "follow-up-en": "Application follow-up",
  "thank-you-en": "Thank-you after an interview",
  "program-follow-up-en": "Programme follow-up",
  "application-en": "Sending an application",
  "linkedin-en": "LinkedIn message",
  "spontaneous-en": "Open application",
};

// i18n-ignore-start: French email templates and their French names (one language's content; the English one is above)
export const DEFAULT_EMAIL_TEMPLATES: EmailTemplate[] = [
  {
    id: "follow-up-fr",
    name: "Relance candidature (FR)",
    language: "fr",
    purpose: "FOLLOW_UP",
    subject: "Suivi de ma candidature : {{title}}",
    body:
      "Bonjour {{contactFirstName}},\n\nJe me permets de revenir vers vous concernant ma candidature au poste de {{title}} chez {{organization}}, envoyée le {{appliedDate}}.\n\nJe reste très intéressé par cette opportunité et disponible pour un échange à votre convenance.\n\nBien cordialement,\n{{userName}}",
  },
  english("follow-up-en", "Relance candidature (EN)"),
  {
    id: "thank-you-fr",
    name: "Remerciement après entretien (FR)",
    language: "fr",
    purpose: "THANK_YOU",
    subject: "Merci pour notre échange : {{title}}",
    body:
      "Bonjour {{contactFirstName}},\n\nMerci pour le temps que vous m'avez accordé aujourd'hui. Notre échange a renforcé mon intérêt pour le poste de {{title}} chez {{organization}}.\n\nJe reste à votre disposition pour toute information complémentaire.\n\nBien cordialement,\n{{userName}}",
  },
  {
    id: "program-follow-up-fr",
    name: "Relance formation (FR)",
    language: "fr",
    purpose: "FOLLOW_UP",
    subject: "Candidature : {{title}}",
    body:
      "Madame, Monsieur,\n\nJ'ai déposé ma candidature pour la formation {{title}} ({{organization}}) le {{appliedDate}}. Je souhaiterais savoir si mon dossier est complet et connaître le calendrier prévu pour les réponses.\n\nJe vous remercie par avance.\n\nCordialement,\n{{userName}}",
  },
];

/** Templates added later: appended to saved template lists once (bootstrap "messageTemplates"). */
export const ADDED_EMAIL_TEMPLATES: EmailTemplate[] = [
  {
    id: "application-fr",
    name: "Envoi de candidature (FR)",
    language: "fr",
    purpose: "APPLICATION",
    subject: "Candidature : {{title}}",
    body:
      "Bonjour {{contactFirstName}},\n\nJe vous adresse ma candidature au poste de {{title}} chez {{organization}}. Vous trouverez mon CV en pièce jointe.\n\n{{headline}}, je serais ravi d'échanger avec vous sur ce poste.\n\nBien cordialement,\n{{userName}}",
  },
  english("application-en", "Envoi de candidature (EN)"),
  {
    id: "linkedin-fr",
    name: "Message LinkedIn (FR)",
    language: "fr",
    purpose: "LINKEDIN",
    subject: "",
    body: "Bonjour {{contactFirstName}}, je m'intéresse au poste de {{title}} chez {{organization}}. {{headline}}, j'aimerais échanger quelques minutes avec vous. Bonne journée, {{userName}}",
  },
  english("linkedin-en", "Message LinkedIn (EN)"),
  {
    id: "spontaneous-fr",
    name: "Candidature spontanée (FR)",
    language: "fr",
    purpose: "SPONTANEOUS",
    subject: "Candidature spontanée : {{organization}}",
    body:
      "Bonjour {{contactFirstName}},\n\nJe suis {{headline}} et je suis votre travail chez {{organization}} avec intérêt. Je me permets de vous proposer ma candidature pour rejoindre votre équipe ; vous trouverez mon CV en pièce jointe.\n\nSeriez-vous disponible pour un court échange ?\n\nBien cordialement,\n{{userName}}",
  },
  english("thank-you-en", "Remerciement après entretien (EN)"),
];
// i18n-ignore-end

/**
 * Default templates per language. French users get both languages (they often apply abroad in English); English
 * users get the English templates only, so a draft never starts in French by surprise. The same id always holds the
 * same text, so the "added later" list can be merged by id.
 */
const EMAIL_TEMPLATES: Record<Locale, { defaults: EmailTemplate[]; added: EmailTemplate[] }> = {
  fr: { defaults: DEFAULT_EMAIL_TEMPLATES, added: ADDED_EMAIL_TEMPLATES },
  en: {
    defaults: (["follow-up-en", "thank-you-en", "program-follow-up-en"] as const).map((id) => english(id, EN_NAMES[id])),
    added: (["application-en", "linkedin-en", "spontaneous-en"] as const).map((id) => english(id, EN_NAMES[id])),
  },
};

/** Every default email template in the given language (what a new user starts with, and what "reset" restores). */
export function defaultEmailTemplates(locale: Locale): EmailTemplate[] {
  return [...EMAIL_TEMPLATES[locale].defaults, ...EMAIL_TEMPLATES[locale].added];
}

/** Templates added after the first version, in the given language: appended once to template lists saved before. */
export function addedEmailTemplates(locale: Locale): EmailTemplate[] {
  return EMAIL_TEMPLATES[locale].added;
}

/** Subjects of the first defaults, before the long dash was removed from French emails. */
// i18n-ignore-start: former French subjects, matched against stored values
export const LEGACY_TEMPLATE_SUBJECTS: Record<string, [string, string]> = {
  "follow-up-fr": ["Suivi de ma candidature — {{title}}", "Suivi de ma candidature : {{title}}"],
  "thank-you-fr": ["Merci pour notre échange — {{title}}", "Merci pour notre échange : {{title}}"],
  "program-follow-up-fr": ["Candidature — {{title}}", "Candidature : {{title}}"],
};
// i18n-ignore-end

export const onboardingSettingsSchema = z.object({
  completedAt: z.string().nullable().default(null),
  demoLoaded: z.boolean().default(false),
  /** Welcome step reached (lib/onboarding ONBOARDING_STEPS): the window can be closed midway and reopened there. */
  step: z.string().max(40).nullable().default(null),
});

/** Calendar page view preferences (remembered show / hide of Career OS's own categories). */
export const calendarSettingsSchema = z.object({
  /** Kinds of Career OS events hidden on the Calendar page (CalendarEventKind). « Postulé » is hidden at first. */
  hiddenKinds: z.array(z.string().max(30)).max(30).default(["APPLIED"]),
});

export const settingsSchema = z.object({
  general: generalSettingsSchema.prefault({}),
  followUp: followUpSettingsSchema.prefault({}),
  profile: profileSchema.prefault({}),
  ai: aiSettingsSchema.prefault({}),
  automation: automationSettingsSchema.prefault({}),
  templates: templatesSettingsSchema.prefault({}),
  emailTemplates: z.array(emailTemplateSchema).max(50).default([...DEFAULT_EMAIL_TEMPLATES, ...ADDED_EMAIL_TEMPLATES]),
  customSources: z.array(z.string().trim().min(1).max(100)).max(50).default([]),
  onboarding: onboardingSettingsSchema.prefault({}),
  calendar: calendarSettingsSchema.prefault({}),
});

export type AppSettings = z.infer<typeof settingsSchema>;
export type SettingsSection = keyof AppSettings;
export const SETTINGS_SECTIONS = Object.keys(settingsSchema.shape) as SettingsSection[];

export const DEFAULT_SETTINGS: AppSettings = settingsSchema.parse({});

export function isDocumentKind(value: string): value is (typeof DOCUMENT_KINDS)[number] {
  return (DOCUMENT_KINDS as readonly string[]).includes(value);
}
