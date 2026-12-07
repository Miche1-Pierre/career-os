/**
 * Demonstration data: every row is flagged is_demo and removed by "Delete demo data".
 * Demo documents are generated as small PDFs inside the app data folder (never in your documents library).
 * The words come from `demo-content.ts`, in the user's language when the demo is loaded (French or English).
 */
import fs from "node:fs/promises";
import path from "node:path";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/server/db";
import * as s from "@/server/db/schema";
import { addDays, formatInstant, todayISO, zonedTimeToInstant, type ISODate } from "@/lib/dates";
import type { StoredCaptureResult } from "@/lib/capture-schema";
import { DEFAULT_PIPELINES, familyOf, type DocumentKind, type OpportunityType, type PipelineKey } from "@/lib/constants";
import type { OpportunityInput } from "@/lib/schemas";
import { DEFAULT_CHECKLISTS } from "@/lib/settings-schema";
import type { Locale } from "@/i18n/locales";
import { SYSTEM, type Ctx } from "@/server/context";
import { serverT, userLocale } from "@/server/i18n";
import { snapshotBuffer, storageConfig } from "@/server/storage";
import { getSettings, updateSettingsSection } from "./settings";
import { createOpportunity } from "./opportunities";
import { createInterview } from "./interviews";
import { attachDocument } from "./documents";
import { hashContent } from "@/server/capture";
import { demoContent, type DemoContent } from "./demo-content";
import { addPlace, createMove, upsertListing } from "./moves";
import { addProcedures } from "./procedures";
import { upsertTrip } from "./trips";
import type { TripLegInput } from "@/lib/trips";
import { mergeBooking, withStepStatus } from "@/lib/booking";

// ---------------------------------------------------------------------------
// Minimal PDF generator (valid PDF 1.4, Helvetica, one page)
// ---------------------------------------------------------------------------

/** Text for a PDF string in WinAnsi (Latin-1 accents kept, typographic signs simplified, anything else as "?"). */
function pdfEscape(text: string) {
  return text
    .replace(/[—–]/g, "-")
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/…/g, "...")
    .replace(/≈/g, "~")
    .replace(/[\\()]/g, (m) => `\\${m}`)
    .replace(/[^\x20-\x7e\xa0-\xff]/g, "?");
}

export function makePdf(title: string, lines: string[]): Buffer {
  const content = [
    "BT /F1 20 Tf 60 780 Td (" + pdfEscape(title) + ") Tj ET",
    ...lines.map((line, i) => `BT /F1 11 Tf 60 ${745 - i * 18} Td (${pdfEscape(line)}) Tj ET`),
  ].join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${Buffer.byteLength(content, "latin1")} >>\nstream\n${content}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((obj, i) => {
    offsets.push(Buffer.byteLength(pdf, "latin1"));
    pdf += `${i + 1} 0 obj\n${obj}\nendobj\n`;
  });
  const xref = Buffer.byteLength(pdf, "latin1");
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) pdf += `${String(off).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, "latin1");
}

async function demoDocument(
  c: DemoContent,
  name: string,
  kind: DocumentKind,
  versions: { fileName: string; lines: string[]; daysAgo: number; label?: string }[],
  today: ISODate,
  tags: string[] = [],
) {
  const [doc] = await db.insert(s.documents).values({ name, kind, tags, isDemo: true, description: c.documentDescription }).returning();
  const ids: string[] = [];
  let n = 0;
  for (const v of versions) {
    n++;
    const buffer = makePdf(name, [c.pdfVersion(n), ...v.lines]);
    const relativePath = `Demo/${v.fileName}`;
    const abs = path.join(storageConfig.dataDir, "uploads", "Demo", v.fileName);
    await fs.mkdir(path.dirname(abs), { recursive: true });
    await fs.writeFile(abs, buffer);
    const { key, checksum } = await snapshotBuffer(buffer, v.fileName);
    const created = new Date(`${addDays(today, -v.daysAgo)}T10:00:00Z`);
    const [row] = await db
      .insert(s.documentVersions)
      .values({
        documentId: doc.id,
        version: n,
        label: v.label ?? null,
        storage: "UPLOAD",
        relativePath,
        displayPath: `data/uploads/${relativePath}`,
        fileName: v.fileName,
        mimeType: "application/pdf",
        sizeBytes: buffer.byteLength,
        checksum,
        snapshotKey: key,
        fileModifiedAt: (await fs.stat(abs)).mtime,
        isDemo: true,
        createdAt: created,
      })
      .returning();
    ids.push(row.id);
  }
  return { doc, versions: ids };
}

// ---------------------------------------------------------------------------
// Seed
// ---------------------------------------------------------------------------

type Curated = { type: s.TimelineEvent["type"]; day: number; time?: string; title: string; body?: string; direction?: "INBOUND" | "OUTBOUND"; channel?: string; contact?: string; meta?: Record<string, unknown> };

/** Loads the sample data, written in the given language (default: the user's). */
export async function seedDemoData(ctx: Ctx = SYSTEM, options: { locale?: Locale } = {}) {
  const locale = options.locale ?? (await userLocale());
  const c = demoContent(locale);
  const tg = c.tags;
  const labels = await serverT("labels", locale);
  const settings = await getSettings();
  const tz = settings.general.timezone;
  const today = todayISO(tz);
  const d = (n: number) => addDays(today, n);
  const at = (n: number, time = "10:00") => zonedTimeToInstant(d(n), time, tz);
  const [{ t0 }] = await db.execute<{ t0: string }>(sql`select now()::text as t0`).then((r) => (Array.isArray(r) ? r : (r as { rows: { t0: string }[] }).rows));

  // Documents
  const [h1, h2, h3] = c.docs.cvHealth.versions;
  const cvHealth = await demoDocument(
    c,
    c.docs.cvHealth.name,
    "CV",
    [
      { ...h1, daysAgo: 60 },
      { ...h2, daysAgo: 30 },
      { ...h3, daysAgo: 13 },
    ],
    today,
    [tg.healthTech],
  );
  const one = (doc: { fileName: string; lines: string[] }, daysAgo: number) => [{ fileName: doc.fileName, lines: doc.lines, daysAgo }];
  const cvGeneral = await demoDocument(c, c.docs.cvGeneral.name, "CV", one(c.docs.cvGeneral, 90), today);
  const cvAi = await demoDocument(c, c.docs.cvAi.name, "CV", one(c.docs.cvAi, 40), today, [tg.ai, tg.product]);
  const letterZefir = await demoDocument(c, c.docs.letterZefir.name, "COVER_LETTER", one(c.docs.letterZefir, 12), today);
  const letterGeneric = await demoDocument(c, c.docs.letterGeneric.name, "COVER_LETTER", one(c.docs.letterGeneric, 45), today, [tg.healthTech]);
  const transcript = await demoDocument(c, c.docs.transcript.name, "TRANSCRIPT", one(c.docs.transcript, 120), today);

  const created: Record<string, string> = {};
  const make = async (key: string, input: OpportunityInput) => {
    const result = await createOpportunity(input, ctx, { force: true, isDemo: true });
    created[key] = result.opportunity!.id;
    return result.opportunity!;
  };

  const oz = c.opps.zefir;
  const zefir = await make("zefir", {
    type: "JOB",
    title: "Senior Software Engineer", // i18n-ignore: job title or name, the same in every language
    organizationName: "Zefir",
    organizationWebsite: "https://www.zefir.example",
    status: "TECHNICAL_INTERVIEW",
    priority: "HIGH",
    source: "LINKEDIN",
    url: "https://www.linkedin.com/jobs/view/4000000001",
    locationCity: "Paris",
    locationCountry: "France",
    remotePolicy: "HYBRID",
    summary: oz.summary,
    responsibilities: oz.responsibilities,
    requirements: oz.requirements,
    skills: ["TypeScript", "React", "Node.js", "PostgreSQL", "AWS"],
    technologies: ["TypeScript", "React", "Node.js", "PostgreSQL", "AWS", "Docker"],
    niceToHave: oz.niceToHave,
    benefits: oz.benefits,
    details: { contractType: "CDI", seniority: "Senior", experienceYears: 5, salaryMin: 70000, salaryMax: 87000, salaryCurrency: "EUR", salaryPeriod: "YEAR", salaryText: oz.salaryText },
    appliedAt: d(-12),
    discoveredAt: d(-14),
    tags: [tg.startup, tg.france, tg.software],
    contacts: [
      { fullName: "Jean Dupont", role: "Talent Acquisition Manager", email: "jean.dupont@zefir.example", relationship: "RECRUITER", opportunityRole: oz.recruiterRole },
      { fullName: "Claire Martin", role: "Engineering Manager", relationship: "HIRING_MANAGER", opportunityRole: oz.managerRole },
    ],
    provenance: {
      "details.salaryMin": { source: "EXTRACTED", confidence: "HIGH", evidence: oz.evidence.salary, verified: true, by: "AI" },
      "details.salaryMax": { source: "EXTRACTED", confidence: "HIGH", evidence: oz.evidence.salary, verified: true, by: "AI" },
      locationCity: { source: "EXTRACTED", confidence: "HIGH", evidence: oz.evidence.city, verified: true, by: "AI" },
      remotePolicy: { source: "EXTRACTED", confidence: "HIGH", evidence: oz.evidence.remote, verified: true, by: "AI" },
      locationCountry: { source: "INFERRED", confidence: "HIGH", evidence: oz.evidence.country, verified: false, by: "AI" },
      "details.seniority": { source: "INFERRED", confidence: "MEDIUM", evidence: oz.evidence.seniority, verified: false, by: "AI" },
      skills: { source: "EXTRACTED", confidence: "HIGH", evidence: "TypeScript, React, Node.js, PostgreSQL, AWS", verified: true, by: "AI" },
    },
  });

  const roche = await make("roche", {
    type: "JOB",
    title: c.opps.roche.title,
    organizationName: "Roche",
    organizationWebsite: "https://www.roche.com",
    status: "APPLIED",
    priority: "HIGH",
    source: "COMPANY_WEBSITE",
    url: "https://careers.roche.example/jobs/digital-health-software-engineer",
    locationCity: "Basel",
    locationCountry: "Switzerland",
    remotePolicy: "HYBRID",
    summary: c.opps.roche.summary,
    requirements: c.opps.roche.requirements,
    skills: ["TypeScript", "Angular", "Java", "Cloud"],
    appliedAt: d(-9),
    discoveredAt: d(-11),
    nextFollowUpAt: d(-2),
    tags: [tg.healthTech, tg.international, tg.largeCompany],
    contacts: [{ fullName: "Marc Weber", role: "Talent Acquisition Partner", email: "marc.weber@roche.example", relationship: "RECRUITER", opportunityRole: c.opps.roche.recruiterRole }],
  });

  const siemens = await make("siemens", {
    type: "JOB",
    title: c.opps.siemens.title,
    organizationName: "Siemens Healthineers",
    status: "TO_APPLY",
    priority: "CRITICAL",
    source: "WELCOME_TO_THE_JUNGLE",
    url: "https://www.welcometothejungle.com/fr/companies/siemens-healthineers/jobs/ai-product-manager",
    locationCity: "Erlangen",
    locationCountry: "Germany",
    remotePolicy: "HYBRID",
    summary: c.opps.siemens.summary,
    requirements: c.opps.siemens.requirements,
    skills: c.opps.siemens.skills,
    deadline: d(6),
    discoveredAt: d(-3),
    tags: [tg.ai, tg.product, tg.healthTech, tg.international],
  });

  const om = c.opps.master;
  const master = await make("master", {
    type: "FORMATION",
    title: om.title,
    organizationName: "Université Paris Cité", // i18n-ignore: job title or name, the same in every language
    organizationWebsite: "https://u-paris.fr",
    status: "PREPARING",
    priority: "HIGH",
    source: "MON_MASTER",
    url: "https://www.monmaster.gouv.fr/formation/demo-master-bioinformatique",
    locationCity: "Paris",
    locationCountry: "France",
    summary: om.summary,
    requirements: om.requirements,
    skills: om.skills,
    requiredDocuments: om.requiredDocuments,
    details: { ...om.details, format: "FULL_TIME" },
    applicationOpensAt: d(-20),
    deadline: d(4),
    deadlineTime: "23:59",
    discoveredAt: d(-25),
    tags: [tg.bioinformatics, tg.master, tg.france],
    contacts: [{ fullName: "Dr. Sophie Laurent", role: om.contactRole, relationship: "PROFESSOR", opportunityRole: om.contactOpportunityRole }],
  });

  const epfl = await make("epfl", {
    type: "FORMATION",
    title: "MSc Life Sciences Engineering, Bioinformatics track", // i18n-ignore: job title or name, the same in every language
    organizationName: "EPFL",
    organizationWebsite: "https://www.epfl.ch",
    status: "RESEARCHING",
    source: "UNIVERSITY_WEBSITE",
    url: "https://www.epfl.ch/education/master/programs/life-sciences-engineering/",
    locationCity: "Lausanne",
    locationCountry: "Switzerland",
    summary: c.opps.epfl.summary,
    requirements: c.opps.epfl.requirements,
    details: { level: "MSc", format: "FULL_TIME", ...c.opps.epfl.details },
    applicationOpensAt: d(5),
    deadline: d(60),
    discoveredAt: d(-6),
    tags: [tg.bioinformatics, tg.international, tg.master],
  });

  const doctolib = await make("doctolib", {
    type: "JOB",
    title: "Full-stack Engineer", // i18n-ignore: job title or name, the same in every language
    organizationName: "Doctolib",
    status: "REJECTED",
    source: "REFERRAL",
    sourceDetail: c.opps.doctolib.sourceDetail,
    locationCity: "Paris",
    locationCountry: "France",
    remotePolicy: "HYBRID",
    skills: ["Ruby on Rails", "React", "PostgreSQL"],
    appliedAt: d(-35),
    discoveredAt: d(-37),
    tags: [tg.healthTech, tg.france, tg.fullStack],
  });

  const alan = await make("alan", {
    type: "JOB",
    title: "Backend Engineer", // i18n-ignore: job title or name, the same in every language
    organizationName: "Alan",
    status: "FOLLOW_UP",
    source: "WELCOME_TO_THE_JUNGLE",
    locationCity: "Paris",
    locationCountry: "France",
    remotePolicy: "REMOTE",
    skills: ["Python", "PostgreSQL", "AWS"],
    appliedAt: d(-45),
    discoveredAt: d(-46),
    nextFollowUpAt: d(4),
    tags: [tg.healthTech, tg.remote],
  });

  const owkin = await make("owkin", {
    type: "JOB",
    title: "Machine Learning Engineer", // i18n-ignore: job title or name, the same in every language
    organizationName: "Owkin",
    status: "OFFER",
    source: "NETWORKING",
    locationCity: "Paris",
    locationCountry: "France",
    remotePolicy: "HYBRID",
    skills: ["Python", "PyTorch", "MLOps"],
    details: { contractType: "CDI", salaryMin: 65000, salaryMax: 75000, salaryCurrency: "EUR", salaryPeriod: "YEAR", salaryText: c.opps.owkin.salaryText },
    appliedAt: d(-30),
    discoveredAt: d(-33),
    tags: [tg.ai, tg.healthTech, tg.bioinformatics],
  });

  await make("datadog", {
    type: "JOB",
    title: c.opps.datadog.title,
    organizationName: "Datadog",
    status: "DISCOVERED",
    source: "LINKEDIN",
    locationCity: "Paris",
    locationCountry: "France",
    discoveredAt: d(-1),
    tags: [tg.software],
  });

  const sanofi = await make("sanofi", {
    type: "VIE",
    title: c.opps.sanofi.title,
    organizationName: "Sanofi",
    status: "TO_APPLY",
    source: "JOB_BOARD",
    sourceDetail: c.opps.sanofi.sourceDetail,
    locationCity: "Singapore",
    locationCountry: "Singapore",
    details: { contractType: "VIE", duration: c.opps.sanofi.duration, languages: c.opps.sanofi.languages },
    deadline: d(20),
    discoveredAt: d(-2),
    tags: [tg.asia, tg.international, tg.healthTech],
  });

  // Interviews
  const iv = c.interviews;
  await createInterview(
    {
      opportunityId: zefir.id,
      kind: "HR",
      scheduledAt: at(-6, "10:00").toISOString(),
      durationMinutes: 30,
      meetingUrl: "https://meet.google.com/demo-hr-call",
      participants: [{ name: "Jean Dupont", role: iv.recruiterRole }],
      status: "COMPLETED",
      outcome: "PASSED",
      feedback: iv.hrFeedback,
    },
    ctx,
    { advanceStage: false, isDemo: true },
  );
  const questionKinds = ["EXPECTED", "EXPECTED", "TO_ASK", "TO_ASK"] as const;
  await createInterview(
    {
      opportunityId: zefir.id,
      kind: "TECHNICAL",
      scheduledAt: at(2, "14:00").toISOString(),
      durationMinutes: 60,
      meetingUrl: "https://meet.google.com/abc-defg-hij",
      participants: [{ name: "Claire Martin", role: iv.managerRole }],
      preparation: iv.techPreparation,
      questions: iv.questions.map((q, i) => ({ id: `q${i + 1}`, kind: questionKinds[i], question: q.question, answer: q.answer })),
    },
    ctx,
    { advanceStage: false, isDemo: true },
  );

  // Documents used
  await attachDocument({ opportunityId: zefir.id, documentVersionId: cvHealth.versions[2], role: "CV" }, ctx);
  await attachDocument({ opportunityId: zefir.id, documentVersionId: letterZefir.versions[0], role: "COVER_LETTER" }, ctx);
  await attachDocument({ opportunityId: roche.id, documentVersionId: cvHealth.versions[1], role: "CV" }, ctx);
  await attachDocument({ opportunityId: roche.id, documentVersionId: letterGeneric.versions[0], role: "COVER_LETTER" }, ctx);
  await attachDocument({ opportunityId: doctolib.id, documentVersionId: cvHealth.versions[0], role: "CV" }, ctx);
  await attachDocument({ opportunityId: alan.id, documentVersionId: cvGeneral.versions[0], role: "CV" }, ctx);
  await attachDocument({ opportunityId: owkin.id, documentVersionId: cvAi.versions[0], role: "CV" }, ctx);
  await attachDocument({ opportunityId: master.id, documentVersionId: cvGeneral.versions[0], role: "CV" }, ctx);
  await attachDocument({ opportunityId: master.id, documentVersionId: transcript.versions[0], role: "TRANSCRIPT" }, ctx);

  // Checklist progress: items of the default checklists, by position (read, research, CV, letter, submit, follow up,
  // interview for a job; eligibility first for a programme), found in the language the checklist was written in.
  const markDone = async (opportunityId: string, type: OpportunityType, indexes: number[]) => {
    const defaults = DEFAULT_CHECKLISTS[type];
    const current = settings.templates[type] ?? [];
    const sameShape = current.length === defaults.length && current.every((item, i) => item.kind === defaults[i].kind && item.autoRule === defaults[i].autoRule);
    const titles = indexes.flatMap((i) => [defaults[i]?.title, sameShape ? current[i]?.title : undefined]).filter((t): t is string => !!t);
    if (titles.length) await db.update(s.tasks).set({ done: true, doneAt: new Date() }).where(and(eq(s.tasks.opportunityId, opportunityId), inArray(s.tasks.title, titles)));
  };
  await markDone(zefir.id, "JOB", [0, 1, 6]);
  await markDone(roche.id, "JOB", [0, 1]);
  await markDone(master.id, "FORMATION", [0]);
  await markDone(owkin.id, "JOB", [0, 1, 3, 5, 6]);
  await markDone(doctolib.id, "JOB", [0, 1, 3]);
  await markDone(alan.id, "JOB", [0, 3, 5]);

  // Curated, back-dated timelines
  const tl = c.timeline;
  const stageRows = await db.select({ pipeline: s.pipelineStages.pipeline, key: s.pipelineStages.key, label: s.pipelineStages.label }).from(s.pipelineStages);
  const stageLabel = (pipeline: PipelineKey, key: string) =>
    stageRows.find((r) => r.pipeline === pipeline && r.key === key)?.label ?? DEFAULT_PIPELINES[pipeline].find((st) => st.key === key)?.label ?? key;
  const contactId = async (name: string) => (await db.select({ id: s.contacts.id }).from(s.contacts).where(eq(s.contacts.fullName, name)))[0]?.id ?? null;
  const timeline = async (opportunityId: string, events: Curated[]) => {
    await db.delete(s.timelineEvents).where(eq(s.timelineEvents.opportunityId, opportunityId));
    for (const e of events) {
      await db.insert(s.timelineEvents).values({
        opportunityId,
        type: e.type,
        occurredAt: at(e.day, e.time ?? "10:00"),
        title: e.title,
        body: e.body ?? null,
        direction: e.direction ?? null,
        channel: e.channel ?? null,
        contactId: e.contact ? await contactId(e.contact) : null,
        actor: e.type === "IMPORTED" ? "AI" : "USER",
        metadata: e.meta ?? {},
        isDemo: true,
      });
    }
    const first = events[0];
    if (first) await db.update(s.opportunities).set({ createdAt: at(first.day, "09:00") }).where(eq(s.opportunities.id, opportunityId));
  };
  const statusOf = (type: OpportunityType) => (day: number, from: string, to: string, time?: string): Curated => {
    const pipeline = familyOf(type);
    return {
      type: "STATUS_CHANGED",
      day,
      time,
      title: `${stageLabel(pipeline, from)} → ${stageLabel(pipeline, to)}`,
      meta: { fromKey: from, toKey: to, fromCategory: categoryOf(from), toCategory: categoryOf(to) },
    };
  };
  const status = statusOf("JOB");
  const programStatus = statusOf("FORMATION");
  const attached = (label: string, name: string, version: number) => `${label}: ${name} v${version}`;
  await timeline(zefir.id, [
    { type: "IMPORTED", day: -14, time: "09:12", title: tl.imported, body: tl.capturedFrom },
    { type: "DOCUMENT_ATTACHED", day: -12, time: "18:20", title: attached(labels("documentKind.CV"), c.docs.cvHealth.name, 3) },
    { type: "DOCUMENT_ATTACHED", day: -12, time: "18:21", title: attached(labels("documentKind.COVER_LETTER"), c.docs.letterZefir.name, 1) },
    { type: "APPLIED", day: -12, time: "18:30", title: tl.applied },
    status(-12, "TO_APPLY", "APPLIED", "18:30"),
    { type: "EMAIL", day: -8, time: "11:04", title: tl.hrInvitation.title, body: tl.hrInvitation.body, direction: "INBOUND", channel: "EMAIL", contact: "Jean Dupont" },
    status(-8, "APPLIED", "HR_INTERVIEW", "11:30"),
    { type: "INTERVIEW_DONE", day: -6, time: "10:30", title: tl.hrDone.title, body: tl.hrDone.body },
    status(-5, "HR_INTERVIEW", "TECHNICAL_INTERVIEW", "09:40"),
    { type: "INTERVIEW_SCHEDULED", day: -5, time: "09:41", title: tl.techScheduled(formatInstant(at(2, "14:00"), { timeZone: tz, locale: settings.general.dateLocale })) },
  ]);
  await timeline(roche.id, [
    { type: "CREATED", day: -11, title: tl.created },
    { type: "APPLIED", day: -9, time: "20:15", title: tl.applied },
    status(-9, "PREPARING", "APPLIED", "20:15"),
    { type: "EMAIL", day: -9, time: "20:16", title: tl.rocheAck.title, direction: "INBOUND", channel: "EMAIL", body: tl.rocheAck.body },
  ]);
  await timeline(siemens.id, [{ type: "IMPORTED", day: -3, time: "08:50", title: tl.imported }]);
  await timeline(master.id, [
    { type: "CREATED", day: -25, title: tl.created },
    programStatus(-18, "RESEARCHING", "PREPARING"),
    { type: "NOTE", day: -15, title: tl.masterNote.title, body: tl.masterNote.body, contact: "Dr. Sophie Laurent" },
    { type: "DOCUMENT_ATTACHED", day: -10, title: attached(labels("documentKind.TRANSCRIPT"), c.docs.transcript.name, 1) },
  ]);
  await timeline(epfl.id, [{ type: "CREATED", day: -6, title: tl.created }]);
  await timeline(doctolib.id, [
    { type: "CREATED", day: -37, title: tl.created },
    { type: "APPLIED", day: -35, title: tl.applied },
    status(-35, "TO_APPLY", "APPLIED"),
    { type: "EMAIL", day: -23, title: tl.doctolibReply.title, direction: "INBOUND", channel: "EMAIL", body: tl.doctolibReply.body },
    status(-23, "APPLIED", "REJECTED"),
    { type: "REJECTED", day: -23, title: tl.rejected },
  ]);
  await timeline(alan.id, [
    { type: "CREATED", day: -46, title: tl.created },
    { type: "APPLIED", day: -45, title: tl.applied },
    status(-45, "TO_APPLY", "APPLIED"),
    { type: "FOLLOW_UP_SENT", day: -38, title: tl.followUp(1), direction: "OUTBOUND", channel: "EMAIL" },
    status(-38, "APPLIED", "FOLLOW_UP"),
    { type: "FOLLOW_UP_SENT", day: -24, title: tl.followUp(2), direction: "OUTBOUND", channel: "LINKEDIN" },
    { type: "FOLLOW_UP_SENT", day: -10, title: tl.followUp(3), direction: "OUTBOUND", channel: "EMAIL" },
  ]);
  await timeline(owkin.id, [
    { type: "CREATED", day: -33, title: tl.created },
    { type: "APPLIED", day: -30, title: tl.applied },
    status(-30, "TO_APPLY", "APPLIED"),
    status(-25, "APPLIED", "HR_INTERVIEW"),
    status(-15, "HR_INTERVIEW", "TECHNICAL_INTERVIEW"),
    status(-7, "TECHNICAL_INTERVIEW", "FINAL_INTERVIEW"),
    status(-2, "FINAL_INTERVIEW", "OFFER"),
    { type: "OFFER_RECEIVED", day: -2, title: tl.offer.title, body: tl.offer.body },
  ]);
  await timeline(sanofi.id, [{ type: "CREATED", day: -2, title: tl.created }]);

  // Response / follow-up facts matching the stories
  await db.update(s.opportunities).set({ firstResponseAt: d(-8), lastContactAt: d(-6) }).where(eq(s.opportunities.id, zefir.id));
  await db.update(s.opportunities).set({ firstResponseAt: d(-23), closedAt: d(-23) }).where(eq(s.opportunities.id, doctolib.id));
  await db.update(s.opportunities).set({ followUpCount: 3, lastContactAt: d(-10) }).where(eq(s.opportunities.id, alan.id));
  await db.update(s.opportunities).set({ firstResponseAt: d(-25), expectedResponseAt: d(8) }).where(eq(s.opportunities.id, owkin.id));

  // Descriptive analysis example (Zefir)
  const an = c.analysis;
  await db
    .update(s.opportunities)
    .set({
      analysis: {
        summary: an.summary,
        dimensions: [
          { key: "technical", label: an.technical.label, level: "HIGH", score: 82, rationale: an.technical.rationale, matched: ["TypeScript", "React", "Node.js", "PostgreSQL"], gaps: an.technical.gaps },
          { key: "experience", label: an.experience.label, level: "MEDIUM", score: 65, rationale: an.experience.rationale, matched: [], gaps: an.experience.gaps },
          { key: "domain", label: an.domain.label, level: "UNKNOWN", score: null, rationale: an.domain.rationale, matched: [], gaps: [] },
        ],
        potentialGaps: an.potentialGaps,
        questionsToClarify: an.questionsToClarify,
        suggestedDocuments: [`${c.docs.cvHealth.name} v3`, c.docs.letterZefir.name],
        talkingPoints: an.talkingPoints,
        caveats: an.caveats,
        generatedAt: new Date().toISOString(),
        by: "DEMO",
        model: null,
        promptVersion: "matching_analysis_v1",
      },
    })
    .where(eq(s.opportunities.id, zefir.id));

  // Inbox: one ready-to-review capture, one email awaiting analysis
  const postingText = c.posting.text;
  await db.insert(s.inboxItems).values({
    status: "READY",
    kind: "JOB_POSTING",
    title: c.posting.title,
    sourceType: "PASTE",
    rawText: postingText,
    contentHash: hashContent(postingText),
    result: demoPostingResult(c) as unknown as Record<string, unknown>,
    resultMeta: { provider: "demo", model: null, promptId: "capture_analysis", promptVersion: "capture_analysis_v1", analyzedAt: new Date().toISOString(), by: "SYSTEM" },
    isDemo: true,
  });
  // A Swiss recruiter writes in English, whatever the language of the app.
  const emailText = `From: Marc Weber <marc.weber@roche.example>\nTo: you@example.com\nDate: ${d(-1)} 16:42\nSubject: Interview invitation, Software Engineer, Digital Health\n\nDear candidate,\n\nThank you for your application. We would like to invite you to a first video interview with our hiring manager on ${d(7)} at 10:30 (CET), 45 minutes.\nMeeting link: https://teams.microsoft.com/l/meetup-join/demo\n\nBest regards,\nMarc Weber\nTalent Acquisition Partner, Roche`;
  await db.insert(s.inboxItems).values({ status: "NEW", kind: "EMAIL", title: "Interview invitation, Software Engineer, Digital Health", sourceType: "PASTE", rawText: emailText, contentHash: hashContent(emailText), isDemo: true }); // i18n-ignore: subject of the English e-mail

  // Goals
  await db.insert(s.goals).values([
    { title: c.goals.applications, metric: "APPLICATIONS_SENT", target: 20, period: "MONTH", isDemo: true },
    { title: c.goals.healthTech, metric: "APPLICATIONS_SENT", target: 5, period: "MONTH", filters: { tags: [tg.healthTech] }, isDemo: true },
    { title: c.goals.programs, metric: "OPPORTUNITIES_ADDED", target: 10, period: "QUARTER", filters: { tags: [tg.bioinformatics] }, isDemo: true },
  ]);

  // Installation: the move of the Owkin offer (homes on the map, one being booked, paperwork).
  await seedDemoMove(c, owkin.id, d, ctx);

  // Everything created since t0 is demo data.
  for (const table of ["organizations", "contacts", "opportunities", "documents", "document_versions", "interviews", "tasks", "timeline_events", "inbox_items", "moves", "housing_listings", "procedures", "move_trips"]) {
    await db.execute(sql`update ${sql.identifier(table)} set is_demo = true where created_at >= ${t0}::timestamptz`);
  }
  // Back-dated rows (created_at moved to the past) are flagged via their opportunity.
  await db.execute(sql`update tasks set is_demo = true where opportunity_id in (select id from opportunities where is_demo)`);
  await db.execute(sql`update timeline_events set is_demo = true where opportunity_id in (select id from opportunities where is_demo)`);
  await db.execute(sql`update interviews set is_demo = true where opportunity_id in (select id from opportunities where is_demo)`);

  const onboarding = (await getSettings()).onboarding;
  await updateSettingsSection("onboarding", { ...onboarding, demoLoaded: true }, ctx);
  return { opportunities: Object.keys(created).length };
}


/**
 * The move of the Owkin offer (Paris): the workplace and two places on the map, six homes in several neighbourhoods
 * (statuses, prices and types that differ), one coliving room being booked step by step, and two procedures. Real
 * coordinates, so the map and the commutes work; names of people and platforms are made up.
 */
async function seedDemoMove(c: DemoContent, opportunityId: string, d: (n: number) => ISODate, ctx: Ctx) {
  const m = c.move;
  const arrival = d(42);
  const move = await createMove(
    {
      title: m.title,
      opportunityId,
      city: "Paris",
      country: "France",
      currency: "EUR",
      arrivalDate: arrival,
      workAddress: m.workAddress,
      workLat: 48.8717,
      workLng: 2.3433,
      status: "SEARCHING",
      budget: {
        income: 3900,
        incomeNote: m.incomeNote,
        foodAllowance: 200,
        food: 380,
        lines: [
          { id: "phone", label: m.lines.phone, amount: 35, kind: "EXPENSE" },
          { id: "sport", label: m.lines.sport, amount: 55, kind: "EXPENSE" },
          { id: "leisure", label: m.lines.leisure, amount: 250, kind: "EXPENSE" },
          { id: "insurance", label: m.lines.insurance, amount: 15, kind: "EXPENSE" },
        ],
        transitMonthly: 86,
        housingTarget: 1100,
        savingsTarget: 1200,
        oneOff: [
          { id: "deposit", label: m.oneOff.deposit, amount: 1000 },
          { id: "moving", label: m.oneOff.moving, amount: 350 },
          { id: "furniture", label: m.oneOff.furniture, amount: 400 },
        ],
      },
    },
    ctx,
  );
  await addPlace(move.id, { label: m.places.gym, address: "Rue de Meaux, 75019 Paris", lat: 48.8838, lng: 2.3792 }, ctx); // i18n-ignore: address
  await addPlace(move.id, { label: m.places.station, address: "Place Louis-Armand, 75012 Paris", lat: 48.8443, lng: 2.3744 }, ctx); // i18n-ignore: address

  const L = m.listings;
  // i18n-ignore-start: addresses and neighbourhoods of the sample homes, the same in every language
  const homes = [
    { title: L.canal, url: "https://www.example.com/listings/studio-canal-saint-martin", type: "STUDIO", district: "Paris 10e", address: "Quai de Valmy, 75010 Paris", lat: 48.8722, lng: 2.3637, rent: 980, charges: 60, deposit: 980, availableFrom: d(22), furnished: "YES", roomSizeM2: 24, contacts: { manager: m.agency }, status: "VISIT_PLANNED", visitDate: d(2), visitTime: "18:30", pick: "YES", rating: 5, notes: m.canalNotes },
    { title: L.gareEst, url: "https://www.example.com/listings/studio-gare-de-l-est", type: "STUDIO", district: "Paris 10e", address: "Rue d'Alsace, 75010 Paris", lat: 48.8771, lng: 2.3587, rent: 1050, charges: 40, availableFrom: d(33), furnished: "YES", roomSizeM2: 27, status: "REPLIED", pick: "YES", rating: 4 },
    { title: L.belleville, url: "https://www.coliving.example/belleville", type: "ROOM_COLIVING", district: "Paris 20e", address: "Rue de Belleville, 75020 Paris", lat: 48.8722, lng: 2.3772, rent: 850, charges: 0, allInclusive: true, chargesInclude: m.chargesInclude, deposit: 1700, availableFrom: d(33), minLeaseMonths: 3, furnished: "YES", housemates: 6, status: "APPLIED", rating: 4 },
    { title: L.montreuil, url: "https://www.example.com/flatshare/montreuil-garden", type: "ROOM_FLATSHARE", district: "Montreuil", address: "Rue de Paris, 93100 Montreuil", lat: 48.8586, lng: 2.4357, rent: 620, charges: 50, availableFrom: d(16), furnished: "SEMI", housemates: 3, status: "NEW" },
    { title: L.republique, url: "https://www.example.com/listings/one-bedroom-republique", type: "APARTMENT", district: "Paris 3e", address: "Rue Béranger, 75003 Paris", lat: 48.8665, lng: 2.3627, rent: 1290, charges: 90, availableFrom: d(47), furnished: "YES", roomSizeM2: 38, status: "SHORTLISTED" },
    { title: L.oberkampf, url: "https://www.example.com/listings/studio-oberkampf", type: "STUDIO", district: "Paris 11e", lat: 48.8649, lng: 2.3767, rent: 940, charges: 50, furnished: "YES", status: "GONE" },
  ] as const;
  // i18n-ignore-end
  const ids: string[] = [];
  for (const home of homes) ids.push((await upsertListing({ ...home, moveId: move.id, chargesInclude: "chargesInclude" in home ? [...home.chargesInclude] : undefined }, ctx)).listing.id);

  // The coliving room: request sent and accepted, first payment made, the welcome call next.
  const b = m.booking;
  const { booking } = mergeBooking(
    null,
    {
      channel: "Coliving.example",
      url: "https://www.coliving.example/belleville/book",
      cancellation: b.cancellation,
      freeCancellationUntil: addDays(arrival, -14),
      steps: [
        { ...b.request, kind: "REQUEST" },
        { title: b.firstPayment.title, detail: b.firstPayment.detail, dueText: b.firstPayment.when, kind: "PAYMENT", amount: 425, currency: "EUR", payee: "PLATFORM" },
        { title: b.call.title, detail: b.call.detail, dueText: b.call.when, kind: "CALL" },
        { ...b.secondPayment, kind: "PAYMENT", amount: 425, currency: "EUR", payee: "PLATFORM", dueDate: d(5) },
        { title: b.deposit.title, detail: b.deposit.detail, dueText: b.deposit.when, kind: "DEPOSIT", amount: 1700, currency: "EUR", payee: "LANDLORD" },
        { ...b.moveIn, kind: "MOVE_IN", dueDate: arrival },
        { title: b.rent.title, detail: b.rent.detail, dueText: b.rent.when, kind: "RENT", amount: 850, currency: "EUR", payee: "LANDLORD" },
        { title: b.moveOut.title, detail: b.moveOut.detail, dueText: b.moveOut.when, kind: "MOVE_OUT" },
      ],
    },
    { today: d(-4) },
  );
  booking.steps[0] = withStepStatus(booking.steps[0], "DONE", d(-4));
  booking.steps[1] = withStepStatus(booking.steps[1], "DONE", d(-2));
  await db.update(s.housingListings).set({ booking }).where(eq(s.housingListings.id, ids[2]));

  const p = m.procedures;
  await addProcedures(
    move.id,
    [
      { title: p.insurance.title, category: "INSURANCE", country: "France", summary: p.insurance.summary, dueDate: addDays(arrival, -7), steps: p.insurance.steps.map((title, i) => ({ title, status: i === 0 ? "DONE" : "TODO" })) },
      { title: p.address.title, category: "OTHER", country: "France", summary: p.address.summary, dueDate: addDays(arrival, 14), steps: p.address.steps.map((title) => ({ title })) },
    ],
    ctx,
  );
  await seedDemoTrips(c, move.id, arrival, ctx);
  return move.id;
}

/**
 * Two trips of the sample move: getting there from Lyon the day before arrival (the fast train booked, the slower
 * and cheaper train via Dijon, OUIGO, the coach, carpooling ruled out) and weekends back in Lyon. Real stations and
 * coordinates so the map draws them; sample prices (the trip's note says to check them on the official site).
 */
async function seedDemoTrips(c: DemoContent, moveId: string, arrival: ISODate, ctx: Ctx) {
  const T = c.move.trips;
  const o = T.outbound;
  // i18n-ignore-start: stations, operators and official sites, the same in every language
  const at = {
    lyon: { name: "Lyon Part-Dieu", lat: 45.7606, lng: 4.8593 },
    perrache: { name: "Lyon Perrache", lat: 45.7487, lng: 4.8261 },
    garedelyon: { name: "Paris Gare de Lyon", lat: 48.8443, lng: 2.3744 },
    bercy: { name: "Paris Bercy", lat: 48.8393, lng: 2.3826 },
    perracheBus: { name: "Lyon Perrache (gare routière)", lat: 45.7493, lng: 4.8268 },
    bercySeine: { name: "Paris Bercy Seine (gare routière)", lat: 48.8355, lng: 2.3809 },
  };
  type Stop = { name: string; lat: number; lng: number };
  const leg = (mode: "TRAIN" | "BUS" | "CARPOOL", from: Stop, to: Stop, extra: Omit<TripLegInput, "from" | "to">) => ({
    mode,
    from: from.name,
    to: to.name,
    fromLat: from.lat,
    fromLng: from.lng,
    toLat: to.lat,
    toLng: to.lng,
    fromCountry: "FR",
    toCountry: "FR",
    currency: "EUR",
    ...extra,
  });
  const sncf = { bookingSite: "SNCF Connect", bookingUrl: "https://www.sncf-connect.com/" };
  const source = { label: "SNCF Connect", url: "https://www.sncf-connect.com/" };
  const day = addDays(arrival, -1);
  const cards = [
    { ...T.cards.avantage, operator: "SNCF Voyageurs", country: "FR", price: 49, currency: "EUR", owned: true, url: "https://www.sncf-connect.com/" },
    { ...T.cards.maxJeune, operator: "SNCF Voyageurs", country: "FR", price: 79, currency: "EUR", url: "https://www.sncf-connect.com/" },
  ];
  await upsertTrip(
    moveId,
    {
      title: o.title,
      kind: "OUTBOUND",
      origin: "Lyon",
      originLat: 45.764,
      originLng: 4.8357,
      destination: "Paris",
      destinationLat: 48.8566,
      destinationLng: 2.3522,
      date: day,
      notes: o.notes,
      options: [
        {
          title: o.tgv.title,
          summary: o.tgv.summary,
          status: "BOOKED",
          booking: { reference: "QX7K2P", date: day, time: "10:04", note: o.tgv.bookingNote },
          legs: [leg("TRAIN", at.lyon, at.garedelyon, { operator: "SNCF", line: "TGV INOUI", durationMin: 116, priceMin: 49, priceMax: 49, priceNote: o.tgv.priceNote, frequency: o.tgv.frequency, ...sncf })],
          changes: 0,
          frequency: o.tgv.frequency,
          pros: o.tgv.pros,
          cons: o.tgv.cons,
          sources: [source],
        },
        {
          title: o.ouigo.title,
          summary: o.ouigo.summary,
          legs: [leg("TRAIN", at.lyon, at.garedelyon, { operator: "SNCF", line: "OUIGO", durationMin: 122, priceMin: 19, priceMax: 59, priceNote: o.ouigo.priceNote, frequency: o.ouigo.frequency, ...sncf })],
          changes: 0,
          frequency: o.ouigo.frequency,
          pros: o.ouigo.pros,
          cons: o.ouigo.cons,
          sources: [source],
        },
        {
          title: o.classic.title,
          summary: o.classic.summary,
          legs: [
            // One train that stops at Dijon on the way: a single leg, no change.
            leg("TRAIN", at.perrache, at.bercy, { operator: "SNCF", line: "OUIGO Train Classique", durationMin: 275, ...sncf }),
          ],
          durationMin: 275,
          priceMin: 10,
          priceMax: 30,
          currency: "EUR",
          changes: 0,
          frequency: o.classic.frequency,
          pros: o.classic.pros,
          cons: o.classic.cons,
          sources: [source],
        },
        {
          title: o.bus.title,
          summary: o.bus.summary,
          legs: [leg("BUS", at.perracheBus, at.bercySeine, { operator: "FlixBus", durationMin: 390, priceMin: 15, priceMax: 35, priceNote: o.bus.priceNote, frequency: o.bus.frequency, bookingSite: "FlixBus", bookingUrl: "https://www.flixbus.fr/" })],
          changes: 0,
          frequency: o.bus.frequency,
          pros: o.bus.pros,
          cons: o.bus.cons,
        },
        {
          title: o.carpool.title,
          summary: o.carpool.summary,
          status: "EXCLUDED",
          excludedReason: o.carpool.excluded,
          legs: [leg("CARPOOL", at.lyon, at.garedelyon, { operator: "BlaBlaCar", durationMin: 270, priceMin: 25, priceMax: 40, frequency: o.carpool.frequency, bookingSite: "BlaBlaCar", bookingUrl: "https://www.blablacar.fr/" })],
          frequency: o.carpool.frequency,
          pros: o.carpool.pros,
          cons: o.carpool.cons,
        },
      ],
      cards,
    },
    ctx,
  );
  const w = T.weekends;
  await upsertTrip(
    moveId,
    {
      title: w.title,
      kind: "RECURRING",
      origin: "Paris",
      originLat: 48.8566,
      originLng: 2.3522,
      destination: "Lyon",
      destinationLat: 45.764,
      destinationLng: 4.8357,
      frequencyText: w.frequency,
      options: [
        {
          title: w.tgv.title,
          summary: w.tgv.summary,
          status: "CHOSEN",
          legs: [leg("TRAIN", at.garedelyon, at.lyon, { operator: "SNCF", line: "TGV INOUI", durationMin: 116, priceMin: 49, priceMax: 49, priceNote: w.tgv.priceNote, frequency: w.tgv.frequency, ...sncf })],
          changes: 0,
          pros: w.tgv.pros,
          cons: w.tgv.cons,
          sources: [source],
        },
        {
          title: w.ouigo.title,
          summary: w.ouigo.summary,
          legs: [leg("TRAIN", at.garedelyon, at.lyon, { operator: "SNCF", line: "OUIGO", durationMin: 122, priceMin: 19, priceMax: 59, priceNote: w.ouigo.priceNote, frequency: w.ouigo.frequency, ...sncf })],
          changes: 0,
          pros: w.ouigo.pros,
          cons: w.ouigo.cons,
          sources: [source],
        },
      ],
      cards,
    },
    ctx,
  );
  // i18n-ignore-end
}

function categoryOf(key: string) {
  if (["TO_APPLY"].includes(key)) return "TO_APPLY";
  if (["PREPARING"].includes(key)) return "PREPARING";
  if (["APPLIED", "FOLLOW_UP", "APPLICATION_SUBMITTED", "WAITING"].includes(key)) return "APPLIED";
  if (key.includes("INTERVIEW")) return "INTERVIEW";
  if (["OFFER", "ADMITTED"].includes(key)) return "OFFER";
  if (key === "ACCEPTED") return "WON";
  if (["REJECTED", "WITHDRAWN", "GHOSTED", "CLOSED", "DECLINED"].includes(key)) return "LOST";
  return "BACKLOG";
}

// ---------------------------------------------------------------------------
// Delete
// ---------------------------------------------------------------------------

export async function deleteDemoData(ctx: Ctx = SYSTEM) {
  const result = await db.transaction(async (tx) => {
    const demoOpps = (await tx.select({ id: s.opportunities.id }).from(s.opportunities).where(eq(s.opportunities.isDemo, true))).map((r) => r.id);
    // Interviews go with their application (cascade): their ids are kept to clear their history lines too.
    const demoInterviews = (await tx.select({ id: s.interviews.id }).from(s.interviews).where(eq(s.interviews.isDemo, true))).map((r) => r.id);
    if (demoOpps.length) {
      await tx.delete(s.notifications).where(inArray(s.notifications.entityId, demoOpps));
      await tx.delete(s.auditLogs).where(inArray(s.auditLogs.entityId, demoOpps));
      await tx.delete(s.opportunities).where(inArray(s.opportunities.id, demoOpps));
    }
    // The sample move goes with its homes (booking plans included), places, budget, trips and procedures (and their steps).
    const demoMoves = (await tx.select({ id: s.moves.id }).from(s.moves).where(eq(s.moves.isDemo, true))).map((r) => r.id);
    const demoListings = (await tx.select({ id: s.housingListings.id }).from(s.housingListings).where(eq(s.housingListings.isDemo, true))).map((r) => r.id);
    const demoProcedures = (await tx.select({ id: s.procedures.id }).from(s.procedures).where(eq(s.procedures.isDemo, true))).map((r) => r.id);
    const moveEntities = [...demoMoves, ...demoListings, ...demoProcedures];
    if (moveEntities.length) {
      await tx.delete(s.notifications).where(inArray(s.notifications.entityId, moveEntities));
      await tx.delete(s.auditLogs).where(inArray(s.auditLogs.entityId, moveEntities));
    }
    await tx.delete(s.moveTrips).where(eq(s.moveTrips.isDemo, true));
    await tx.delete(s.procedures).where(eq(s.procedures.isDemo, true));
    await tx.delete(s.housingListings).where(eq(s.housingListings.isDemo, true));
    await tx.delete(s.moves).where(eq(s.moves.isDemo, true));
    await tx.delete(s.inboxItems).where(eq(s.inboxItems.isDemo, true));
    await tx.delete(s.goals).where(eq(s.goals.isDemo, true));
    await tx.delete(s.savedViews).where(eq(s.savedViews.isDemo, true));
    // Keep demo documents still used by real applications (adopt them), delete the rest.
    const used = await tx
      .select({ documentId: s.documentVersions.documentId })
      .from(s.opportunityDocuments)
      .innerJoin(s.documentVersions, eq(s.documentVersions.id, s.opportunityDocuments.documentVersionId));
    const usedDocs = new Set(used.map((u) => u.documentId));
    const demoDocs = await tx.select({ id: s.documents.id }).from(s.documents).where(eq(s.documents.isDemo, true));
    const deletable = demoDocs.map((d) => d.id).filter((id) => !usedDocs.has(id));
    if (deletable.length) await tx.delete(s.documents).where(inArray(s.documents.id, deletable));
    const adopted = demoDocs.map((d) => d.id).filter((id) => usedDocs.has(id));
    if (adopted.length) await tx.update(s.documents).set({ isDemo: false }).where(inArray(s.documents.id, adopted));
    // Contacts & organizations: delete unless referenced by real data.
    const ids = (r: unknown) => ((Array.isArray(r) ? r : (r as { rows: { id: string }[] }).rows) as { id: string }[]).map((x) => x.id);
    const goneContacts = ids(await tx.execute(sql`delete from contacts where is_demo and id not in (select contact_id from opportunity_contacts) returning id`));
    await tx.execute(sql`update contacts set is_demo = false where is_demo`);
    const goneOrgs = ids(
      await tx.execute(
        sql`delete from organizations where is_demo and id not in (select organization_id from opportunities where organization_id is not null) and id not in (select organization_id from contacts where organization_id is not null) returning id`,
      ),
    );
    await tx.execute(sql`update organizations set is_demo = false where is_demo`);
    await tx.execute(sql`delete from tasks where is_demo`);
    await tx.execute(sql`delete from timeline_events where is_demo`);
    // History lines of what was deleted (adopted contacts and organizations keep theirs).
    const gone = [...demoInterviews, ...goneContacts, ...goneOrgs, ...deletable];
    if (gone.length) {
      await tx.delete(s.notifications).where(inArray(s.notifications.entityId, gone));
      await tx.delete(s.auditLogs).where(inArray(s.auditLogs.entityId, gone));
    }
    return { opportunities: demoOpps.length, documents: deletable.length };
  });
  await fs.rm(path.join(storageConfig.dataDir, "uploads", "Demo"), { recursive: true, force: true }).catch(() => {});
  const onboarding = (await getSettings()).onboarding;
  await updateSettingsSection("onboarding", { ...onboarding, demoLoaded: false }, ctx);
  return result;
}

export async function hasDemoData() {
  const [row] = await db.select({ count: sql<number>`count(*)::int` }).from(s.opportunities).where(eq(s.opportunities.isDemo, true));
  return (row?.count ?? 0) > 0;
}

// ---------------------------------------------------------------------------
// Demo capture (lets you try the review flow without any AI configured)
// ---------------------------------------------------------------------------

/** The capture of the demo posting, as the assistant would have read it (in the posting's language). */
function demoPostingResult(c: DemoContent): StoredCaptureResult {
  const p = c.posting;
  const ev = p.evidence;
  return {
    kind: "JOB_POSTING",
    kindConfidence: "HIGH",
    language: p.language,
    title: p.title,
    summary: p.summary,
    opportunity: {
      type: "JOB",
      title: "Software Engineer, Health Data Platform", // i18n-ignore: job title or name, the same in every language
      organizationName: "Withings",
      organizationWebsite: null,
      organizationIndustry: p.industry,
      department: null,
      locationCity: "Issy-les-Moulineaux",
      locationCountry: "France",
      remotePolicy: "HYBRID",
      url: null,
      applicationUrl: null,
      contractType: "CDI",
      seniority: null,
      experienceYears: 3,
      salaryMin: 55000,
      salaryMax: 68000,
      salaryCurrency: "EUR",
      salaryPeriod: "YEAR",
      salaryText: p.salaryText,
      startDate: null,
      duration: null,
      deadline: null,
      deadlineTime: null,
      applicationOpensAt: null,
      level: null,
      entryYear: null,
      format: null,
      tuitionFees: null,
      applicationFee: null,
      teachingLanguage: null,
      languageRequirement: null,
      alternance: null,
      summary: p.opportunitySummary,
      responsibilities: p.responsibilities,
      requirements: p.requirements,
      niceToHave: p.niceToHave,
      skills: p.skills,
      technologies: ["Python", "Go", "PostgreSQL", "Kafka", "Kubernetes"],
      benefits: p.benefits,
      subjects: [],
      careerOutcomes: [],
      requiredDocuments: [],
      suggestedTags: [c.tags.healthTech, c.tags.france],
      questionsToClarify: p.questionsToClarify,
    },
    fieldSources: [
      { field: "organizationName", source: "EXTRACTED", confidence: "HIGH", evidence: ev.organization, verified: true },
      { field: "locationCity", source: "EXTRACTED", confidence: "HIGH", evidence: ev.place, verified: true },
      { field: "locationCountry", source: "EXTRACTED", confidence: "HIGH", evidence: ev.place, verified: true },
      { field: "remotePolicy", source: "EXTRACTED", confidence: "HIGH", evidence: ev.remote, verified: true },
      { field: "contractType", source: "EXTRACTED", confidence: "HIGH", evidence: ev.contract, verified: true },
      { field: "experienceYears", source: "EXTRACTED", confidence: "HIGH", evidence: ev.experience, verified: true },
      { field: "salaryMin", source: "EXTRACTED", confidence: "HIGH", evidence: ev.salary, verified: true },
      { field: "salaryMax", source: "EXTRACTED", confidence: "HIGH", evidence: ev.salary, verified: true },
      { field: "organizationIndustry", source: "INFERRED", confidence: "MEDIUM", evidence: ev.industry, verified: true, note: null },
      { field: "technologies", source: "EXTRACTED", confidence: "HIGH", evidence: ev.technologies, verified: true },
      { field: "requirements", source: "EXTRACTED", confidence: "HIGH", evidence: ev.requirements, verified: true },
    ],
    communication: null,
    note: null,
    contacts: [],
    warnings: [p.warning],
    version: "capture_analysis_v1",
  };
}
