import { normalizeText } from "./text";

/**
 * Flag shown next to a spoken language in the profile (« Anglais (C1) », « English - fluent », « Deutsch »…).
 * A language is not a country: each one gets the flag people usually associate with it, and languages without an
 * obvious one (Arabic, Catalan, Basque…) get none, so the UI keeps its neutral icon.
 */
// i18n-ignore-start: language names in several languages, matching data
const LANGUAGE_FLAGS: Record<string, string> = {
  francais: "FR", french: "FR",
  anglais: "GB", english: "GB",
  espagnol: "ES", spanish: "ES", espanol: "ES", castillan: "ES",
  allemand: "DE", german: "DE", deutsch: "DE",
  italien: "IT", italian: "IT", italiano: "IT",
  portugais: "PT", portuguese: "PT", portugues: "PT",
  neerlandais: "NL", dutch: "NL", nederlands: "NL", flamand: "BE", flemish: "BE",
  luxembourgeois: "LU", luxembourgish: "LU",
  chinois: "CN", chinese: "CN", mandarin: "CN",
  japonais: "JP", japanese: "JP",
  coreen: "KR", korean: "KR",
  russe: "RU", russian: "RU",
  ukrainien: "UA", ukrainian: "UA",
  polonais: "PL", polish: "PL",
  tcheque: "CZ", czech: "CZ",
  slovaque: "SK", slovak: "SK",
  slovene: "SI", slovenian: "SI",
  croate: "HR", croatian: "HR",
  serbe: "RS", serbian: "RS",
  bulgare: "BG", bulgarian: "BG",
  roumain: "RO", romanian: "RO",
  hongrois: "HU", hungarian: "HU",
  grec: "GR", greek: "GR",
  turc: "TR", turkish: "TR",
  suedois: "SE", swedish: "SE",
  norvegien: "NO", norwegian: "NO",
  danois: "DK", danish: "DK",
  finnois: "FI", finnish: "FI",
  islandais: "IS", icelandic: "IS",
  irlandais: "IE", irish: "IE",
  estonien: "EE", estonian: "EE",
  letton: "LV", latvian: "LV",
  lituanien: "LT", lithuanian: "LT",
  hebreu: "IL", hebrew: "IL",
  persan: "IR", persian: "IR", farsi: "IR",
  hindi: "IN",
  bengali: "BD",
  ourdou: "PK", urdu: "PK",
  vietnamien: "VN", vietnamese: "VN",
  thai: "TH",
  indonesien: "ID", indonesian: "ID",
  malais: "MY", malay: "MY",
  tagalog: "PH", filipino: "PH",
};
// i18n-ignore-end

/** ISO country code of the flag for a language label, or null when there is no obvious one. */
export function languageFlag(label: string): string | null {
  const words = normalizeText(label)
    .replace(/\(.*?\)/g, " ")
    .split(/[^a-z]+/)
    .filter(Boolean);
  for (const word of words.slice(0, 2)) {
    const code = LANGUAGE_FLAGS[word];
    if (code) return code;
  }
  return null;
}
