// i18n-ignore-file: French and English text of each suggestion, side by side.
/**
 * Starter set of trusted sources, suggested by Career OS (the user can remove any of them, they never come back).
 * Only official or unambiguous reference sites, 3 to 7 per country (one of them, the official train operator, for trips). Every address was opened on `TRUSTED_SEED_CHECKED_AT`.
 * Add new entries with a new `key`: existing databases receive them at the next start, removed ones stay removed.
 *
 * Each entry carries its French text and, in `en`, its English note (and English name when the site has an official
 * English one). Suggestions are written in the user's language when they are added; rows already there keep theirs.
 */
import type { SourceCategory, SourceNature } from "./trusted-sources";
import { DEFAULT_LOCALE, type Locale } from "@/i18n/locales";

export const TRUSTED_SEED_CHECKED_AT = "2026-12-07";
/** Bump when entries are added, so existing databases get them. */
export const TRUSTED_SEED_VERSION = 2;

export interface TrustedSeed {
  key: string;
  country: string;
  name: string;
  url: string;
  categories: SourceCategory[];
  nature: SourceNature;
  note: string;
}

/** A suggestion with its text in every language (French in `name` / `note`). */
export interface TrustedSeedEntry extends TrustedSeed {
  en: { name?: string; note: string };
}

/** The starter set written in a language (French by default). Pure. */
export function trustedSeeds(locale: Locale = DEFAULT_LOCALE): TrustedSeed[] {
  return TRUSTED_SEED_ENTRIES.map(({ en, ...seed }) => (locale === "en" ? { ...seed, name: en.name ?? seed.name, note: en.note } : seed));
}

export const TRUSTED_SEED_ENTRIES: TrustedSeedEntry[] = [
  // France
  { key: "FR:francetravail", country: "FR", name: "France Travail", url: "https://www.francetravail.fr/", categories: ["JOBS"], nature: "OFFICIAL", note: "Le service public de l’emploi : offres partout en France.", en: { note: "The French public employment service: jobs all over France." } },
  { key: "FR:1jeune1solution", country: "FR", name: "1jeune1solution", url: "https://www.1jeune1solution.gouv.fr/", categories: ["INTERNSHIPS", "JOBS"], nature: "OFFICIAL", note: "Le portail de l’État pour les jeunes : stages, alternance, emplois.", en: { note: "The French government's portal for young people: internships, work-study programs, jobs." } },
  { key: "FR:monvie", country: "FR", name: "Mon Volontariat International", url: "https://mon-vie-via.businessfrance.fr/", categories: ["JOBS"], nature: "OFFICIAL", note: "Les offres de VIE et de VIA, publiées par Business France.", en: { note: "VIE and VIA offers (international volunteer programs), published by Business France." } },
  { key: "FR:parcoursup", country: "FR", name: "Parcoursup", url: "https://www.parcoursup.gouv.fr/", categories: ["STUDIES"], nature: "OFFICIAL", note: "Candidatures en première année d’études supérieures.", en: { note: "Applications for the first year of higher education in France." } },
  { key: "FR:monmaster", country: "FR", name: "Mon Master", url: "https://monmaster.gouv.fr/", categories: ["STUDIES"], nature: "OFFICIAL", note: "La plateforme nationale de candidature en master.", en: { note: "The national platform for master's applications in France." } },
  { key: "FR:servicepublic", country: "FR", name: "Service-Public.gouv.fr", url: "https://www.service-public.gouv.fr/", categories: ["PROCEDURES", "HOUSING"], nature: "OFFICIAL", note: "Le site officiel de l’administration : démarches, droits, aides au logement.", en: { note: "The official French administration website: procedures, rights, housing aid." } },
  { key: "FR:sncfconnect", country: "FR", name: "SNCF Connect", url: "https://www.sncf-connect.com/", categories: ["TRANSPORT"], nature: "OFFICIAL", note: "Le site et l’appli de la SNCF : billets de train (TGV, Intercités, TER) et cartes de réduction, en France et vers l’étranger.", en: { note: "The SNCF website and app: train tickets (TGV, Intercités, regional TER) and railcards, in France and abroad." } },

  // Belgique
  { key: "BE:actiris", country: "BE", name: "Actiris", url: "https://www.actiris.brussels/fr/citoyens/", categories: ["JOBS", "INTERNSHIPS"], nature: "OFFICIAL", note: "Le service public de l’emploi à Bruxelles : offres et stages.", en: { note: "The public employment service in Brussels: jobs and internships." } },
  { key: "BE:forem", country: "BE", name: "Le Forem", url: "https://www.leforem.be/", categories: ["JOBS"], nature: "OFFICIAL", note: "Le service public de l’emploi en Wallonie.", en: { note: "The public employment service in Wallonia." } },
  { key: "BE:vdab", country: "BE", name: "VDAB", url: "https://www.vdab.be/", categories: ["JOBS"], nature: "OFFICIAL", note: "Le service public de l’emploi en Flandre (en néerlandais).", en: { note: "The public employment service in Flanders (in Dutch)." } },
  { key: "BE:mesetudes", country: "BE", name: "Mes études", url: "https://mesetudes.be/", categories: ["STUDIES"], nature: "OFFICIAL", note: "Le portail officiel des études supérieures en Fédération Wallonie-Bruxelles.", en: { note: "The official portal for higher education in the Wallonia-Brussels Federation." } },
  { key: "BE:belgium", country: "BE", name: "Belgium.be", url: "https://www.belgium.be/fr", categories: ["PROCEDURES"], nature: "OFFICIAL", note: "Le portail de l’État fédéral : séjour, travail, logement.", en: { note: "The federal government portal: residence, work, housing." } },
  { key: "BE:dofi", country: "BE", name: "Office des Étrangers", url: "https://dofi.ibz.be/fr", categories: ["PROCEDURES"], nature: "OFFICIAL", note: "Séjour et visas en Belgique, y compris pour les citoyens européens.", en: { name: "Immigration Office (Office des Étrangers)", note: "Residence and visas in Belgium, including for EU citizens." } },
  { key: "BE:sncb", country: "BE", name: "SNCB", url: "https://www.belgiantrain.be/fr", categories: ["TRANSPORT"], nature: "OFFICIAL", note: "Les chemins de fer belges : billets en Belgique et vers les pays voisins, abonnements et tarifs jeunes.", en: { name: "SNCB / NMBS (Belgian Rail)", note: "Belgian railways: tickets in Belgium and to neighbouring countries, passes and youth fares." } },

  // Luxembourg
  { key: "LU:adem", country: "LU", name: "ADEM", url: "https://adem.public.lu/fr.html", categories: ["JOBS"], nature: "OFFICIAL", note: "L’agence publique pour l’emploi : offres et accompagnement.", en: { note: "The public employment agency: jobs and support." } },
  { key: "LU:guichet", country: "LU", name: "Guichet.lu", url: "https://guichet.public.lu/fr/citoyens.html", categories: ["PROCEDURES", "HOUSING"], nature: "OFFICIAL", note: "Le guichet officiel des démarches au Luxembourg.", en: { note: "The official one-stop shop for procedures in Luxembourg." } },
  { key: "LU:logement", country: "LU", name: "Logement.lu", url: "https://logement.public.lu/fr.html", categories: ["HOUSING"], nature: "OFFICIAL", note: "Le ministère du Logement : aides, garantie locative, droits du locataire.", en: { note: "The Ministry of Housing: housing aid, rental deposit, tenants' rights." } },
  { key: "LU:unilu", country: "LU", name: "Université du Luxembourg", url: "https://www.uni.lu/fr/", categories: ["STUDIES"], nature: "RECOGNIZED", note: "L’université publique du pays : bachelors, masters, doctorats.", en: { name: "University of Luxembourg", note: "The country's public university: bachelor's, master's and doctoral programs." } },
  { key: "LU:cfl", country: "LU", name: "CFL", url: "https://www.cfl.lu/fr-fr", categories: ["TRANSPORT"], nature: "OFFICIAL", note: "Les chemins de fer luxembourgeois : trains intérieurs et billets vers la France, la Belgique et l’Allemagne.", en: { name: "CFL (Luxembourg Railways)", note: "Luxembourg railways: domestic trains and tickets to France, Belgium and Germany." } },
  { key: "LU:mobiliteit", country: "LU", name: "mobiliteit.lu", url: "https://www.mobiliteit.lu/fr/", categories: ["TRANSPORT"], nature: "OFFICIAL", note: "Les horaires de tous les transports publics du pays (trains, bus, tram), gratuits à l’intérieur du Luxembourg.", en: { note: "Timetables of all public transport in the country (trains, buses, tram), free within Luxembourg." } },

  // Suisse
  { key: "CH:jobroom", country: "CH", name: "Job-Room", url: "https://www.job-room.ch/", categories: ["JOBS"], nature: "OFFICIAL", note: "Les offres du service public de l’emploi suisse.", en: { note: "Job offers from the Swiss public employment service." } },
  { key: "CH:chch", country: "CH", name: "ch.ch", url: "https://www.ch.ch/fr/", categories: ["PROCEDURES", "HOUSING"], nature: "OFFICIAL", note: "Les informations officielles des autorités suisses : arrivée, permis, logement.", en: { note: "Official information from the Swiss authorities: arrival, permits, housing." } },
  { key: "CH:sem", country: "CH", name: "Secrétariat d’État aux migrations", url: "https://www.sem.admin.ch/fr", categories: ["PROCEDURES"], nature: "OFFICIAL", note: "Permis de séjour et de travail en Suisse.", en: { name: "State Secretariat for Migration (SEM)", note: "Residence and work permits in Switzerland." } },
  { key: "CH:swissuniversities", country: "CH", name: "swissuniversities", url: "https://www.swissuniversities.ch/fr/", categories: ["STUDIES"], nature: "RECOGNIZED", note: "Les hautes écoles suisses : cursus et admission.", en: { note: "Swiss higher education institutions: programs and admission." } },
  { key: "CH:sbb", country: "CH", name: "CFF", url: "https://www.sbb.ch/fr", categories: ["TRANSPORT"], nature: "OFFICIAL", note: "Les chemins de fer fédéraux suisses : billets, horaires, abonnements.", en: { name: "SBB CFF FFS (Swiss Federal Railways)", note: "Swiss Federal Railways: tickets, timetables, travelcards." } },

  // Pays-Bas
  { key: "NL:werk", country: "NL", name: "werk.nl (UWV)", url: "https://www.werk.nl/", categories: ["JOBS"], nature: "OFFICIAL", note: "Le service public de l’emploi néerlandais (en néerlandais).", en: { note: "The Dutch public employment service (in Dutch)." } },
  { key: "NL:studielink", country: "NL", name: "Studielink", url: "https://www.studielink.nl/", categories: ["STUDIES"], nature: "OFFICIAL", note: "L’inscription officielle aux formations de l’enseignement supérieur.", en: { note: "The official enrollment system for higher education programs." } },
  { key: "NL:studyinnl", country: "NL", name: "Study in NL", url: "https://www.studyinnl.org/", categories: ["STUDIES"], nature: "RECOGNIZED", note: "Nuffic, l’organisme public pour étudier aux Pays-Bas : trouver une formation.", en: { note: "Nuffic, the public organization for studying in the Netherlands: find a program." } },
  { key: "NL:ind", country: "NL", name: "IND", url: "https://ind.nl/en", categories: ["PROCEDURES"], nature: "OFFICIAL", note: "Le service de l’immigration : séjour, travail, citoyens européens.", en: { note: "The immigration service: residence, work, EU citizens." } },
  { key: "NL:netherlandsworldwide", country: "NL", name: "NetherlandsWorldwide", url: "https://www.netherlandsworldwide.nl/", categories: ["PROCEDURES"], nature: "OFFICIAL", note: "Le guide officiel pour venir vivre et travailler aux Pays-Bas.", en: { note: "The official guide to living and working in the Netherlands." } },
  { key: "NL:huurcommissie", country: "NL", name: "Huurcommissie", url: "https://www.huurcommissie.nl/", categories: ["HOUSING"], nature: "OFFICIAL", note: "La commission des loyers : vérifier un loyer, régler un litige.", en: { note: "The rent tribunal: check a rent, settle a dispute." } },
  { key: "NL:ns", country: "NL", name: "NS", url: "https://www.ns.nl/en", categories: ["TRANSPORT"], nature: "OFFICIAL", note: "Les chemins de fer néerlandais : trains dans le pays et, via NS International, vers l’étranger.", en: { name: "NS (Dutch Railways)", note: "Dutch railways: trains in the country and, through NS International, abroad." } },

  // Allemagne
  { key: "DE:arbeitsagentur", country: "DE", name: "Bundesagentur für Arbeit", url: "https://www.arbeitsagentur.de/jobsuche/", categories: ["JOBS", "INTERNSHIPS"], nature: "OFFICIAL", note: "La bourse d’emplois officielle : emplois, Ausbildung, stages.", en: { note: "The official job board: jobs, Ausbildung (vocational training), internships." } },
  { key: "DE:makeitingermany", country: "DE", name: "Make it in Germany", url: "https://www.make-it-in-germany.com/", categories: ["JOBS", "PROCEDURES"], nature: "OFFICIAL", note: "Le portail du gouvernement fédéral pour venir travailler en Allemagne.", en: { note: "The federal government's portal for coming to work in Germany." } },
  { key: "DE:daad", country: "DE", name: "DAAD", url: "https://www.daad.de/en/", categories: ["STUDIES"], nature: "RECOGNIZED", note: "L’Office allemand d’échanges universitaires : formations et bourses (en anglais).", en: { note: "The German Academic Exchange Service: programs and scholarships." } },
  { key: "DE:uniassist", country: "DE", name: "uni-assist", url: "https://www.uni-assist.de/", categories: ["STUDIES"], nature: "RECOGNIZED", note: "Le service de candidature de nombreuses universités pour les diplômes étrangers.", en: { note: "The application service of many universities for foreign degrees." } },
  { key: "DE:studierendenwerke", country: "DE", name: "Studierendenwerke", url: "https://www.studierendenwerke.de/", categories: ["HOUSING"], nature: "RECOGNIZED", note: "Le réseau des services étudiants : résidences et logement étudiant.", en: { note: "The network of student services: residences and student housing." } },
  { key: "DE:bahn", country: "DE", name: "Deutsche Bahn", url: "https://int.bahn.de/fr", categories: ["TRANSPORT"], nature: "OFFICIAL", note: "Les chemins de fer allemands : billets, horaires, BahnCard et Deutschlandticket.", en: { note: "German railways: tickets, timetables, BahnCard and Deutschlandticket." } },

  // Royaume-Uni
  { key: "GB:findajob", country: "GB", name: "Find a job", url: "https://findajob.dwp.gov.uk/", categories: ["JOBS"], nature: "OFFICIAL", note: "Le service d’offres d’emploi du gouvernement britannique.", en: { note: "The UK government's job search service." } },
  { key: "GB:apprenticeship", country: "GB", name: "Find an apprenticeship", url: "https://www.findapprenticeship.service.gov.uk/", categories: ["INTERNSHIPS"], nature: "OFFICIAL", note: "Les offres d’apprentissage officielles (Angleterre).", en: { note: "Official apprenticeship offers (England)." } },
  { key: "GB:ucas", country: "GB", name: "UCAS", url: "https://www.ucas.com/", categories: ["STUDIES"], nature: "RECOGNIZED", note: "Le service de candidature aux universités britanniques.", en: { note: "The application service for UK universities." } },
  { key: "GB:visas", country: "GB", name: "GOV.UK : visas et immigration", url: "https://www.gov.uk/browse/visas-immigration", categories: ["PROCEDURES"], nature: "OFFICIAL", note: "Visas, permis et droit de travailler au Royaume-Uni.", en: { name: "GOV.UK: visas and immigration", note: "Visas, permits and the right to work in the UK." } },
  { key: "GB:renting", country: "GB", name: "GOV.UK : location", url: "https://www.gov.uk/private-renting", categories: ["HOUSING"], nature: "OFFICIAL", note: "Droits du locataire, bail, dépôt de garantie.", en: { name: "GOV.UK: private renting", note: "Tenants' rights, tenancy, deposit." } },
  { key: "GB:nationalrail", country: "GB", name: "National Rail", url: "https://www.nationalrail.co.uk/", categories: ["TRANSPORT"], nature: "OFFICIAL", note: "Les horaires et billets de tous les trains britanniques, et les cartes de réduction (Railcards).", en: { note: "Timetables and tickets for every train in Great Britain, and Railcards." } },

  // Canada
  { key: "CA:guichetemplois", country: "CA", name: "Guichet-Emplois", url: "https://www.guichetemplois.gc.ca/accueil", categories: ["JOBS"], nature: "OFFICIAL", note: "Le site d’emploi officiel du gouvernement du Canada.", en: { name: "Job Bank (Guichet-Emplois)", note: "The Government of Canada's official job site." } },
  { key: "CA:ircc", country: "CA", name: "Immigration, Réfugiés et Citoyenneté Canada", url: "https://www.canada.ca/fr/immigration-refugies-citoyennete.html", categories: ["PROCEDURES"], nature: "OFFICIAL", note: "Visas, permis de travail et d’études.", en: { name: "Immigration, Refugees and Citizenship Canada", note: "Visas, work and study permits." } },
  { key: "CA:eic", country: "CA", name: "Expérience internationale Canada", url: "https://www.canada.ca/fr/immigration-refugies-citoyennete/services/travailler-canada/eic.html", categories: ["PROCEDURES", "INTERNSHIPS"], nature: "OFFICIAL", note: "PVT, Jeunes professionnels, stage coop international.", en: { name: "International Experience Canada", note: "Working Holiday (PVT), Young Professionals, International Co-op (Internship)." } },
  { key: "CA:quebecimmigration", country: "CA", name: "Immigration Québec", url: "https://www.quebec.ca/immigration", categories: ["PROCEDURES"], nature: "OFFICIAL", note: "Les démarches propres au Québec (travail, études, installation).", en: { note: "Procedures specific to Quebec (work, studies, settling in)." } },
  { key: "CA:educanada", country: "CA", name: "ÉduCanada", url: "https://www.educanada.ca/index.aspx?lang=fra", categories: ["STUDIES"], nature: "OFFICIAL", note: "Le portail officiel pour étudier au Canada.", en: { name: "EduCanada", note: "The official portal for studying in Canada." } },
  { key: "CA:tal", country: "CA", name: "Tribunal administratif du logement", url: "https://www.tal.gouv.qc.ca/fr/", categories: ["HOUSING"], nature: "OFFICIAL", note: "Au Québec : bail, loyer, litiges avec le propriétaire.", en: { name: "Tribunal administratif du logement (Quebec housing tribunal)", note: "In Quebec: lease, rent, disputes with the landlord." } },
  { key: "CA:viarail", country: "CA", name: "VIA Rail", url: "https://www.viarail.ca/fr", categories: ["TRANSPORT"], nature: "OFFICIAL", note: "Le transporteur ferroviaire national : trains entre les villes canadiennes.", en: { note: "The national passenger rail company: trains between Canadian cities." } },

  // États-Unis
  { key: "US:j1visa", country: "US", name: "BridgeUSA (visa J-1)", url: "https://j1visa.state.gov/", categories: ["INTERNSHIPS", "PROCEDURES"], nature: "OFFICIAL", note: "Le programme officiel J-1 : stages et formations aux États-Unis.", en: { name: "BridgeUSA (J-1 visa)", note: "The official J-1 program: internships and training in the United States." } },
  { key: "US:educationusa", country: "US", name: "EducationUSA", url: "https://educationusa.state.gov/", categories: ["STUDIES"], nature: "OFFICIAL", note: "Le réseau du département d’État pour étudier aux États-Unis.", en: { note: "The State Department's network for studying in the United States." } },
  { key: "US:embassyvisas", country: "US", name: "Ambassade des États-Unis en France : visas", url: "https://fr.usembassy.gov/fr/visas-fr/", categories: ["PROCEDURES"], nature: "OFFICIAL", note: "Demander un visa depuis la France : types de visas, rendez-vous, documents.", en: { name: "US Embassy in France: visas", note: "Applying for a visa from France: visa types, appointments, documents." } },
  { key: "US:uscis", country: "US", name: "USCIS", url: "https://www.uscis.gov/", categories: ["PROCEDURES"], nature: "OFFICIAL", note: "Statuts, autorisations de travail, formulaires officiels.", en: { note: "Status, work authorization, official forms." } },
  { key: "US:amtrak", country: "US", name: "Amtrak", url: "https://www.amtrak.com/", categories: ["TRANSPORT"], nature: "OFFICIAL", note: "Le transporteur ferroviaire national : trains entre les villes américaines.", en: { note: "The national passenger rail company: trains between US cities." } },

  // Union européenne (valables dans tous les pays de l’UE, de l’EEE et en Suisse)
  { key: "EU:eures", country: "EU", name: "EURES", url: "https://eures.europa.eu/index_fr", categories: ["JOBS"], nature: "OFFICIAL", note: "Le portail européen de la mobilité de l’emploi : offres dans toute l’Europe.", en: { note: "The European job mobility portal: jobs all over Europe." } },
  { key: "EU:eucareers", country: "EU", name: "EU Careers", url: "https://eu-careers.europa.eu/fr", categories: ["JOBS", "INTERNSHIPS"], nature: "OFFICIAL", note: "Emplois et stages dans les institutions européennes.", en: { note: "Jobs and internships in the EU institutions." } },
  { key: "EU:erasmus", country: "EU", name: "Erasmus+", url: "https://erasmus-plus.ec.europa.eu/fr", categories: ["STUDIES", "INTERNSHIPS"], nature: "OFFICIAL", note: "Études et stages dans un autre pays européen.", en: { note: "Studies and internships in another European country." } },
  { key: "EU:youreurope", country: "EU", name: "L’Europe est à vous", url: "https://europa.eu/youreurope/citizens/index_fr.htm", categories: ["PROCEDURES"], nature: "OFFICIAL", note: "Vivre, travailler, étudier dans un autre pays de l’UE : droits et démarches.", en: { name: "Your Europe", note: "Living, working and studying in another EU country: rights and procedures." } },
  { key: "EU:eurostar", country: "EU", name: "Eurostar", url: "https://www.eurostar.com/fr-fr", categories: ["TRANSPORT"], nature: "OFFICIAL", note: "Les trains à grande vitesse entre Paris, Bruxelles, Amsterdam, Cologne et Londres.", en: { note: "High-speed trains between Paris, Brussels, Amsterdam, Cologne and London." } },
];

/** The starter set in French (tests, scripts, callers without a language). */
export const TRUSTED_SEEDS: TrustedSeed[] = trustedSeeds(DEFAULT_LOCALE);
