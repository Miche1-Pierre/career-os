/**
 * Starter set of trusted sources, suggested by Career OS (the user can remove any of them, they never come back).
 * Only official or unambiguous reference sites, 3 to 6 per country. Every address was opened on `TRUSTED_SEED_CHECKED_AT`.
 * Add new entries with a new `key`: existing databases receive them at the next start, removed ones stay removed.
 */
import type { SourceCategory, SourceNature } from "./trusted-sources";

export const TRUSTED_SEED_CHECKED_AT = "2026-11-28";
/** Bump when entries are added, so existing databases get them. */
export const TRUSTED_SEED_VERSION = 1;

export interface TrustedSeed {
  key: string;
  country: string;
  name: string;
  url: string;
  categories: SourceCategory[];
  nature: SourceNature;
  note: string;
}

export const TRUSTED_SEEDS: TrustedSeed[] = [
  // France
  { key: "FR:francetravail", country: "FR", name: "France Travail", url: "https://www.francetravail.fr/", categories: ["JOBS"], nature: "OFFICIAL", note: "Le service public de l’emploi : offres partout en France." },
  { key: "FR:1jeune1solution", country: "FR", name: "1jeune1solution", url: "https://www.1jeune1solution.gouv.fr/", categories: ["INTERNSHIPS", "JOBS"], nature: "OFFICIAL", note: "Le portail de l’État pour les jeunes : stages, alternance, emplois." },
  { key: "FR:monvie", country: "FR", name: "Mon Volontariat International", url: "https://mon-vie-via.businessfrance.fr/", categories: ["JOBS"], nature: "OFFICIAL", note: "Les offres de VIE et de VIA, publiées par Business France." },
  { key: "FR:parcoursup", country: "FR", name: "Parcoursup", url: "https://www.parcoursup.gouv.fr/", categories: ["STUDIES"], nature: "OFFICIAL", note: "Candidatures en première année d’études supérieures." },
  { key: "FR:monmaster", country: "FR", name: "Mon Master", url: "https://monmaster.gouv.fr/", categories: ["STUDIES"], nature: "OFFICIAL", note: "La plateforme nationale de candidature en master." },
  { key: "FR:servicepublic", country: "FR", name: "Service-Public.gouv.fr", url: "https://www.service-public.gouv.fr/", categories: ["PROCEDURES", "HOUSING"], nature: "OFFICIAL", note: "Le site officiel de l’administration : démarches, droits, aides au logement." },

  // Belgique
  { key: "BE:actiris", country: "BE", name: "Actiris", url: "https://www.actiris.brussels/fr/citoyens/", categories: ["JOBS", "INTERNSHIPS"], nature: "OFFICIAL", note: "Le service public de l’emploi à Bruxelles : offres et stages." },
  { key: "BE:forem", country: "BE", name: "Le Forem", url: "https://www.leforem.be/", categories: ["JOBS"], nature: "OFFICIAL", note: "Le service public de l’emploi en Wallonie." },
  { key: "BE:vdab", country: "BE", name: "VDAB", url: "https://www.vdab.be/", categories: ["JOBS"], nature: "OFFICIAL", note: "Le service public de l’emploi en Flandre (en néerlandais)." },
  { key: "BE:mesetudes", country: "BE", name: "Mes études", url: "https://mesetudes.be/", categories: ["STUDIES"], nature: "OFFICIAL", note: "Le portail officiel des études supérieures en Fédération Wallonie-Bruxelles." },
  { key: "BE:belgium", country: "BE", name: "Belgium.be", url: "https://www.belgium.be/fr", categories: ["PROCEDURES"], nature: "OFFICIAL", note: "Le portail de l’État fédéral : séjour, travail, logement." },
  { key: "BE:dofi", country: "BE", name: "Office des Étrangers", url: "https://dofi.ibz.be/fr", categories: ["PROCEDURES"], nature: "OFFICIAL", note: "Séjour et visas en Belgique, y compris pour les citoyens européens." },

  // Luxembourg
  { key: "LU:adem", country: "LU", name: "ADEM", url: "https://adem.public.lu/fr.html", categories: ["JOBS"], nature: "OFFICIAL", note: "L’agence publique pour l’emploi : offres et accompagnement." },
  { key: "LU:guichet", country: "LU", name: "Guichet.lu", url: "https://guichet.public.lu/fr/citoyens.html", categories: ["PROCEDURES", "HOUSING"], nature: "OFFICIAL", note: "Le guichet officiel des démarches au Luxembourg." },
  { key: "LU:logement", country: "LU", name: "Logement.lu", url: "https://logement.public.lu/fr.html", categories: ["HOUSING"], nature: "OFFICIAL", note: "Le ministère du Logement : aides, garantie locative, droits du locataire." },
  { key: "LU:unilu", country: "LU", name: "Université du Luxembourg", url: "https://www.uni.lu/fr/", categories: ["STUDIES"], nature: "RECOGNIZED", note: "L’université publique du pays : bachelors, masters, doctorats." },

  // Suisse
  { key: "CH:jobroom", country: "CH", name: "Job-Room", url: "https://www.job-room.ch/", categories: ["JOBS"], nature: "OFFICIAL", note: "Les offres du service public de l’emploi suisse." },
  { key: "CH:chch", country: "CH", name: "ch.ch", url: "https://www.ch.ch/fr/", categories: ["PROCEDURES", "HOUSING"], nature: "OFFICIAL", note: "Les informations officielles des autorités suisses : arrivée, permis, logement." },
  { key: "CH:sem", country: "CH", name: "Secrétariat d’État aux migrations", url: "https://www.sem.admin.ch/fr", categories: ["PROCEDURES"], nature: "OFFICIAL", note: "Permis de séjour et de travail en Suisse." },
  { key: "CH:swissuniversities", country: "CH", name: "swissuniversities", url: "https://www.swissuniversities.ch/fr/", categories: ["STUDIES"], nature: "RECOGNIZED", note: "Les hautes écoles suisses : cursus et admission." },

  // Pays-Bas
  { key: "NL:werk", country: "NL", name: "werk.nl (UWV)", url: "https://www.werk.nl/", categories: ["JOBS"], nature: "OFFICIAL", note: "Le service public de l’emploi néerlandais (en néerlandais)." },
  { key: "NL:studielink", country: "NL", name: "Studielink", url: "https://www.studielink.nl/", categories: ["STUDIES"], nature: "OFFICIAL", note: "L’inscription officielle aux formations de l’enseignement supérieur." },
  { key: "NL:studyinnl", country: "NL", name: "Study in NL", url: "https://www.studyinnl.org/", categories: ["STUDIES"], nature: "RECOGNIZED", note: "Nuffic, l’organisme public pour étudier aux Pays-Bas : trouver une formation." },
  { key: "NL:ind", country: "NL", name: "IND", url: "https://ind.nl/en", categories: ["PROCEDURES"], nature: "OFFICIAL", note: "Le service de l’immigration : séjour, travail, citoyens européens." },
  { key: "NL:netherlandsworldwide", country: "NL", name: "NetherlandsWorldwide", url: "https://www.netherlandsworldwide.nl/", categories: ["PROCEDURES"], nature: "OFFICIAL", note: "Le guide officiel pour venir vivre et travailler aux Pays-Bas." },
  { key: "NL:huurcommissie", country: "NL", name: "Huurcommissie", url: "https://www.huurcommissie.nl/", categories: ["HOUSING"], nature: "OFFICIAL", note: "La commission des loyers : vérifier un loyer, régler un litige." },

  // Allemagne
  { key: "DE:arbeitsagentur", country: "DE", name: "Bundesagentur für Arbeit", url: "https://www.arbeitsagentur.de/jobsuche/", categories: ["JOBS", "INTERNSHIPS"], nature: "OFFICIAL", note: "La bourse d’emplois officielle : emplois, Ausbildung, stages." },
  { key: "DE:makeitingermany", country: "DE", name: "Make it in Germany", url: "https://www.make-it-in-germany.com/", categories: ["JOBS", "PROCEDURES"], nature: "OFFICIAL", note: "Le portail du gouvernement fédéral pour venir travailler en Allemagne." },
  { key: "DE:daad", country: "DE", name: "DAAD", url: "https://www.daad.de/en/", categories: ["STUDIES"], nature: "RECOGNIZED", note: "L’Office allemand d’échanges universitaires : formations et bourses (en anglais)." },
  { key: "DE:uniassist", country: "DE", name: "uni-assist", url: "https://www.uni-assist.de/", categories: ["STUDIES"], nature: "RECOGNIZED", note: "Le service de candidature de nombreuses universités pour les diplômes étrangers." },
  { key: "DE:studierendenwerke", country: "DE", name: "Studierendenwerke", url: "https://www.studierendenwerke.de/", categories: ["HOUSING"], nature: "RECOGNIZED", note: "Le réseau des services étudiants : résidences et logement étudiant." },

  // Royaume-Uni
  { key: "GB:findajob", country: "GB", name: "Find a job", url: "https://findajob.dwp.gov.uk/", categories: ["JOBS"], nature: "OFFICIAL", note: "Le service d’offres d’emploi du gouvernement britannique." },
  { key: "GB:apprenticeship", country: "GB", name: "Find an apprenticeship", url: "https://www.findapprenticeship.service.gov.uk/", categories: ["INTERNSHIPS"], nature: "OFFICIAL", note: "Les offres d’apprentissage officielles (Angleterre)." },
  { key: "GB:ucas", country: "GB", name: "UCAS", url: "https://www.ucas.com/", categories: ["STUDIES"], nature: "RECOGNIZED", note: "Le service de candidature aux universités britanniques." },
  { key: "GB:visas", country: "GB", name: "GOV.UK : visas et immigration", url: "https://www.gov.uk/browse/visas-immigration", categories: ["PROCEDURES"], nature: "OFFICIAL", note: "Visas, permis et droit de travailler au Royaume-Uni." },
  { key: "GB:renting", country: "GB", name: "GOV.UK : location", url: "https://www.gov.uk/private-renting", categories: ["HOUSING"], nature: "OFFICIAL", note: "Droits du locataire, bail, dépôt de garantie." },

  // Canada
  { key: "CA:guichetemplois", country: "CA", name: "Guichet-Emplois", url: "https://www.guichetemplois.gc.ca/accueil", categories: ["JOBS"], nature: "OFFICIAL", note: "Le site d’emploi officiel du gouvernement du Canada." },
  { key: "CA:ircc", country: "CA", name: "Immigration, Réfugiés et Citoyenneté Canada", url: "https://www.canada.ca/fr/immigration-refugies-citoyennete.html", categories: ["PROCEDURES"], nature: "OFFICIAL", note: "Visas, permis de travail et d’études." },
  { key: "CA:eic", country: "CA", name: "Expérience internationale Canada", url: "https://www.canada.ca/fr/immigration-refugies-citoyennete/services/travailler-canada/eic.html", categories: ["PROCEDURES", "INTERNSHIPS"], nature: "OFFICIAL", note: "PVT, Jeunes professionnels, stage coop international." },
  { key: "CA:quebecimmigration", country: "CA", name: "Immigration Québec", url: "https://www.quebec.ca/immigration", categories: ["PROCEDURES"], nature: "OFFICIAL", note: "Les démarches propres au Québec (travail, études, installation)." },
  { key: "CA:educanada", country: "CA", name: "ÉduCanada", url: "https://www.educanada.ca/index.aspx?lang=fra", categories: ["STUDIES"], nature: "OFFICIAL", note: "Le portail officiel pour étudier au Canada." },
  { key: "CA:tal", country: "CA", name: "Tribunal administratif du logement", url: "https://www.tal.gouv.qc.ca/fr/", categories: ["HOUSING"], nature: "OFFICIAL", note: "Au Québec : bail, loyer, litiges avec le propriétaire." },

  // États-Unis
  { key: "US:j1visa", country: "US", name: "BridgeUSA (visa J-1)", url: "https://j1visa.state.gov/", categories: ["INTERNSHIPS", "PROCEDURES"], nature: "OFFICIAL", note: "Le programme officiel J-1 : stages et formations aux États-Unis." },
  { key: "US:educationusa", country: "US", name: "EducationUSA", url: "https://educationusa.state.gov/", categories: ["STUDIES"], nature: "OFFICIAL", note: "Le réseau du département d’État pour étudier aux États-Unis." },
  { key: "US:embassyvisas", country: "US", name: "Ambassade des États-Unis en France : visas", url: "https://fr.usembassy.gov/fr/visas-fr/", categories: ["PROCEDURES"], nature: "OFFICIAL", note: "Demander un visa depuis la France : types de visas, rendez-vous, documents." },
  { key: "US:uscis", country: "US", name: "USCIS", url: "https://www.uscis.gov/", categories: ["PROCEDURES"], nature: "OFFICIAL", note: "Statuts, autorisations de travail, formulaires officiels." },

  // Union européenne (valables dans tous les pays de l’UE, de l’EEE et en Suisse)
  { key: "EU:eures", country: "EU", name: "EURES", url: "https://eures.europa.eu/index_fr", categories: ["JOBS"], nature: "OFFICIAL", note: "Le portail européen de la mobilité de l’emploi : offres dans toute l’Europe." },
  { key: "EU:eucareers", country: "EU", name: "EU Careers", url: "https://eu-careers.europa.eu/fr", categories: ["JOBS", "INTERNSHIPS"], nature: "OFFICIAL", note: "Emplois et stages dans les institutions européennes." },
  { key: "EU:erasmus", country: "EU", name: "Erasmus+", url: "https://erasmus-plus.ec.europa.eu/fr", categories: ["STUDIES", "INTERNSHIPS"], nature: "OFFICIAL", note: "Études et stages dans un autre pays européen." },
  { key: "EU:youreurope", country: "EU", name: "L’Europe est à vous", url: "https://europa.eu/youreurope/citizens/index_fr.htm", categories: ["PROCEDURES"], nature: "OFFICIAL", note: "Vivre, travailler, étudier dans un autre pays de l’UE : droits et démarches." },
];
