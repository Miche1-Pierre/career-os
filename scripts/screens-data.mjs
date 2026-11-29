/**
 * What scripts/screens.mjs shows and where it writes it: the list of screens, the sample data added on top of the app's
 * own examples (a move with housing, a master's abroad with its paperwork, a CV, saved searches, an offer), and the
 * pure helpers (dates, file names, the site's zoom areas). No browser and no I/O here: tested in tests/screens.test.ts.
 *
 * The screens are in English, the same for the French and the English Store listings and for the site.
 */

/** Interface language of the screens, its date format and the browser's language. */
export const LANG = "en";
export const DATE_LOCALE = "en-GB";
export const BROWSER_LOCALE = "en-GB";

/**
 * Every screen, in capture order.
 *  - site/screens/<name>.webp (2880 × 1800) for each one: the site shows them.
 *  - store: position in the Microsoft Store listing (docs/store/images/NN-<name>.png, 1920 × 1200). The first ones are
 *    the most visible: the home and the day first (what the app is), then applications, the import review, an
 *    application and its analysis, documents and CV, and the move (map, paperwork) that other trackers don't do.
 *  - crop: a part of the screen saved on its own for the site (the CV page in the « bento »).
 * The site's link previews (og.png) are drawn by scripts/store-art.mjs from these screens.
 */
export const SHOTS = [
  { name: "home", store: 1 },
  { name: "home-form" },
  { name: "today", store: 2 },
  { name: "board", store: 3 },
  { name: "inbox-item", store: 4, storeName: "to-sort" },
  { name: "application", store: 5 },
  { name: "analysis", store: 6 },
  { name: "interviews" },
  { name: "offer" },
  { name: "documents", store: 7 },
  { name: "cv-editor", store: 8, crop: "cv-crop" },
  { name: "searches" },
  { name: "sources" },
  { name: "calendar" },
  { name: "move-map", store: 9 },
  { name: "move-housing" },
  { name: "move-budget" },
  { name: "move-procedures", store: 10, storeName: "procedures" },
  { name: "contacts" },
  { name: "analytics" },
];

/** The site pages whose feature menu zooms on the screens (data-focus): French and English, the same images. */
export const SITE_PAGES = ["site/index.html", "site/en/index.html"];

/** File name of a screen in the Store listing (01-home.png …), null when it is not in the listing. */
export function storeFile(shot) {
  return shot.store ? `${String(shot.store).padStart(2, "0")}-${shot.storeName ?? shot.name}.png` : null;
}

/** Files of a screen, relative to the repository. */
export function outputPaths(shot) {
  const store = storeFile(shot);
  return {
    site: `site/screens/${shot.name}.webp`,
    crop: shot.crop ? `site/screens/${shot.crop}.webp` : null,
    store: store ? `docs/store/images/${store}` : null,
  };
}

/** Calendar day (YYYY-MM-DD) in a time zone. */
export function isoDay(date, timeZone = "Europe/Paris") {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

/** YYYY-MM-DD plus a number of days (calendar arithmetic, no time zone involved). */
export function addDays(iso, days) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Zoom areas of a screen for the site, "x,y,w,h;x,y,w,h" in the 1440 × 900 frame of the screenshot. */
export function focusValue(rects) {
  return rects
    .filter(Boolean)
    .map((r) => [r.x, r.y, r.width, r.height].map((n) => Math.max(0, Math.round(n))).join(","))
    .join(";");
}

/**
 * Writes the zoom areas measured on the screens into a site page: each feature button names its screen
 * (data-img="/screens/<name>.webp") and gets data-focus="…". Returns the page and the screens it changed.
 */
export function applyFocus(html, focusByShot) {
  const changed = [];
  const out = html.replace(/<button\b[^>]*\bdata-img="([^"]+)"[^>]*>/g, (tag, img) => {
    const name = img.split("/").pop().replace(/\.webp$/, "");
    const value = focusByShot[name];
    if (value === undefined) return tag;
    const next = /\bdata-focus="[^"]*"/.test(tag) ? tag.replace(/\bdata-focus="[^"]*"/, `data-focus="${value}"`) : tag.replace(/\s*>$/, ` data-focus="${value}">`);
    if (next !== tag) changed.push(name);
    return next;
  });
  return { html: out, changed };
}

// ---------------------------------------------------------------------------
// Sample data added to the app's own examples (« Explore with examples »)
// ---------------------------------------------------------------------------

/**
 * Everything the screens need that the app's examples do not have. `today` is the user's calendar day: dates are
 * relative to it so the screens always look current. Camille is a software engineer in digital health, like the
 * examples' applications (Zefir, Roche, Owkin…).
 */
export function sampleData(today) {
  const arrival = addDays(today, 42);
  const day = (n) => addDays(today, n);
  return {
    userName: "Camille",
    profile: {
      fullName: "Camille Martin",
      email: "camille.martin@example.com",
      phone: "+33 6 12 34 56 78",
      location: "Lyon, France",
      headline: "Software engineer, digital health",
      summary: "Four years building useful health tools: remote patient monitoring, appointment booking, AI document sorting. TypeScript, React, Node.js and PostgreSQL every day.",
      yearsOfExperience: 4,
      skills: ["TypeScript", "React", "Node.js", "PostgreSQL", "Python", "AWS", "Docker"],
      languages: ["French (native)", "English (C1)"],
      education: ["Master's in Computer Science, Université de Lyon (2024)"],
      targetRoles: ["Software engineer", "Product engineer"],
      targetDomains: ["Digital health", "Applied AI"],
      preferredLocations: ["Paris", "Lyon", "Lausanne"],
    },
    /** Terms of the offer received from Owkin (the examples' OFFER application). */
    offer: {
      contractType: "CDI",
      contractLabel: "Permanent contract, executive status",
      salaryGross: 70000,
      period: "YEAR",
      currency: "EUR",
      startDate: day(45),
      hoursPerWeek: 35,
      workAddress: "Boulevard Montmartre, 75009 Paris, France",
      remote: "2 days a week",
      mealVoucherPerDay: 10,
      benefits: ["Health insurance fully covered", "50% of the Navigo travel pass refunded", "€1,500 training budget a year"],
      trialPeriod: "4 months, renewable once",
      noticePeriod: "3 months",
      paidLeave: "25 working days plus 10 extra days off",
      decisionDeadline: day(5),
    },
    paris: {
      move: {
        title: "Moving to Paris",
        city: "Paris",
        country: "France",
        currency: "EUR",
        arrivalDate: arrival,
        workAddress: "Boulevard Montmartre, 75009 Paris",
        workLat: 48.8717,
        workLng: 2.3433,
        status: "SEARCHING",
      },
      budget: {
        income: 3900,
        incomeNote: "Net salary from the Owkin offer",
        foodAllowance: 200,
        food: 380,
        lines: [
          { id: "phone", label: "Phone and internet", amount: 35, kind: "EXPENSE" },
          { id: "sport", label: "Climbing", amount: 55, kind: "EXPENSE" },
          { id: "leisure", label: "Going out and extras", amount: 250, kind: "EXPENSE" },
          { id: "insurance", label: "Home insurance", amount: 15, kind: "EXPENSE" },
        ],
        transitMonthly: 86,
        housingTarget: 1100,
        savingsTarget: 1200,
        oneOff: [
          { id: "deposit", label: "Deposit", amount: 1000 },
          { id: "moving", label: "Moving van", amount: 350 },
          { id: "furniture", label: "Small furniture", amount: 400 },
        ],
      },
      place: { label: "Climbing gym", address: "Rue de Meaux, 75019 Paris", lat: 48.8838, lng: 2.3792 },
      listings: [
        {
          title: "Furnished studio, Canal Saint-Martin",
          url: "https://www.example.com/listings/studio-canal-saint-martin",
          type: "STUDIO",
          district: "Paris 10e",
          address: "Quai de Valmy, 75010 Paris",
          lat: 48.8722,
          lng: 2.3637,
          rent: 980,
          charges: 60,
          deposit: 980,
          availableFrom: addDays(arrival, -20),
          furnished: "YES",
          roomSizeM2: 24,
          contacts: { manager: "Agence du Canal" },
          status: "VISIT_PLANNED",
          visitDate: day(2),
          visitTime: "18:30",
          pick: "YES",
          rating: 5,
        },
        {
          title: "Studio near Gare de l'Est",
          url: "https://www.example.com/listings/studio-gare-de-l-est",
          type: "STUDIO",
          district: "Paris 10e",
          address: "Rue d'Alsace, 75010 Paris",
          lat: 48.8771,
          lng: 2.3587,
          rent: 1050,
          charges: 40,
          availableFrom: addDays(arrival, -9),
          furnished: "YES",
          roomSizeM2: 27,
          status: "REPLIED",
          pick: "YES",
          rating: 4,
        },
        {
          title: "Coliving room, Belleville",
          url: "https://www.example.com/coliving/belleville",
          type: "ROOM_COLIVING",
          district: "Paris 20e",
          address: "Rue de Belleville, 75020 Paris",
          lat: 48.8722,
          lng: 2.3772,
          rent: 850,
          charges: 0,
          allInclusive: true,
          chargesInclude: ["Electricity", "Internet", "Cleaning of shared areas"],
          availableFrom: addDays(arrival, -9),
          minLeaseMonths: 3,
          furnished: "YES",
          housemates: 6,
          status: "CONTACTED",
        },
        {
          title: "Flatshare with a garden, Montreuil",
          url: "https://www.example.com/flatshare/montreuil-garden",
          type: "ROOM_FLATSHARE",
          district: "Montreuil",
          address: "Rue de Paris, 93100 Montreuil",
          lat: 48.8586,
          lng: 2.4357,
          rent: 620,
          charges: 50,
          availableFrom: addDays(arrival, -26),
          furnished: "SEMI",
          housemates: 3,
          status: "NEW",
        },
        {
          title: "Bright one-bedroom flat, République",
          url: "https://www.example.com/listings/one-bedroom-republique",
          type: "APARTMENT",
          district: "Paris 3e",
          address: "Rue Béranger, 75003 Paris",
          lat: 48.8665,
          lng: 2.3627,
          rent: 1290,
          charges: 90,
          availableFrom: addDays(arrival, 5),
          furnished: "YES",
          roomSizeM2: 38,
          status: "SHORTLISTED",
        },
        {
          title: "Studio on Rue Oberkampf",
          url: "https://www.example.com/listings/studio-oberkampf",
          type: "STUDIO",
          district: "Paris 11e",
          lat: 48.8649,
          lng: 2.3767,
          rent: 940,
          charges: 50,
          furnished: "YES",
          status: "GONE",
        },
      ],
      search: {
        domain: "HOUSING",
        name: "Studio or coliving · Paris · max €1,100",
        criteria: { city: "Paris", country: "FR", maxTotalMonthly: 1100, currency: "EUR", furnished: "PREFERRED", types: ["STUDIO", "ROOM_COLIVING"], from: addDays(arrival, -21) },
        schedule: "DAILY",
      },
    },
    lausanne: {
      move: {
        title: "Master's in Lausanne",
        city: "Lausanne",
        country: "Switzerland",
        currency: "CHF",
        arrivalDate: addDays(today, 268),
        workAddress: "EPFL, 1015 Lausanne",
        workLat: 46.5191,
        workLng: 6.5668,
        status: "PLANNING",
      },
    },
    searches: [
      {
        domain: "JOBS",
        name: "Software engineer, digital health · Paris, Lyon",
        criteria: { keywords: ["software engineer", "digital health"], locations: ["Paris", "Lyon"], countries: ["FR"], remoteOk: true, maxAgeDays: 14 },
        schedule: "DAILY",
      },
      {
        domain: "JOBS",
        name: "Product engineer, health · Lausanne, Geneva",
        criteria: { keywords: ["product engineer", "health"], locations: ["Lausanne", "Geneva"], countries: ["CH"], maxAgeDays: 30 },
        schedule: "WEEKLY",
      },
    ],
    cv: cvSeed(),
  };
}

/** A real-looking CV (entries + one variant), imported with POST /api/v1/cv/import then exported to the documents. */
export function cvSeed() {
  return {
    entries: [
      {
        key: "globex",
        section: "EXPERIENCE",
        lang: LANG,
        title: "Software Engineer, Globex Santé, Lyon",
        dates: "Sept 2024 - present",
        bullets: ["Remote patient monitoring platform used by **40 clinics** (Node.js, PostgreSQL)", "AI sorting of medical documents, from the idea to production", "Code reviews and mentoring of two junior developers"],
      },
      {
        key: "initech",
        section: "EXPERIENCE",
        lang: LANG,
        title: "Full-stack Developer (work-study), Initech, Villeurbanne",
        dates: "Sept 2022 - Aug 2024",
        bullets: ["Online appointment booking for **25 health centres** (React, TypeScript)", "Testing with patients, redesign of the booking journey"],
      },
      { key: "master", section: "EDUCATION", lang: LANG, title: "Master's in Computer Science, Université de Lyon", dates: "2022 - 2024", subtitle: "software engineering track" },
      { key: "licence", section: "EDUCATION", lang: LANG, title: "Bachelor's in Computer Science, Université de Lyon", dates: "2019 - 2022" },
      {
        key: "volunteer",
        section: "PROJECT",
        lang: LANG,
        title: "Volunteer, Santé pour tous (health charity)",
        dates: "since 2021",
        bullets: ["Sign-up site for prevention workshops in high schools"],
      },
    ],
    variants: [
      {
        key: "health",
        name: "Software engineer, health",
        lang: LANG,
        fileName: "CV Camille Martin.pdf",
        header: {
          name: "Camille MARTIN",
          title: "Software Engineer, Digital Health",
          lines: ["Lyon, France", "camille.martin@example.com"],
          links: ["linkedin.com/in/camille-martin-example"],
        },
        sections: [
          { kind: "TEXT", title: "Profile", text: "Software engineer focused on carers and patients. Four years building useful health tools, from talking with users to shipping to production." },
          { kind: "ENTRIES", title: "Experience", entries: ["globex", "initech"] },
          { kind: "ENTRIES", title: "Education", entries: ["master", "licence"] },
          {
            kind: "SKILLS",
            title: "Skills",
            aside: "French (native), English (C1)",
            columns: 2,
            lines: [
              { label: "Languages", text: "TypeScript, Python, SQL" },
              { label: "Tools", text: "React, Node.js, PostgreSQL, AWS, Docker" },
            ],
          },
          { kind: "ENTRIES", title: "Volunteering", entries: ["volunteer"] },
        ],
      },
    ],
  };
}
