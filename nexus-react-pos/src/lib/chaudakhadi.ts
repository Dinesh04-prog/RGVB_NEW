/**
 * Marathi Chaudakhadi (चौदाखडी) helper for phonetic/assisted Devanagari search.
 * Maps English prefix letters or Devanagari consonants to their 14 vowel forms.
 */

const CHAUDAKHADI_MATRAS: readonly string[] = [
  '',      // अ (inherent)
  'ा',    // आ
  'ि',    // इ
  'ी',    // ई
  'ु',    // उ
  'ू',    // ऊ
  'े',    // ए
  'ै',    // ऐ
  'ो',    // ओ
  'ौ',    // औ
  'ं',    // अं
  'ः',    // अः
  'ॅ',    // अॅ
  'ॉ',    // ऑ
];

const VOWEL_CHAUDAKHADI: readonly string[] = [
  'अ', 'आ', 'इ', 'ई', 'उ', 'ऊ', 'ए', 'ऐ', 'ओ', 'औ', 'अं', 'अः', 'अॅ', 'अॉ',
];

const LATIN_TO_CONSONANTS: ReadonlyArray<[string, readonly string[]]> = [
  // Multi-char digraphs first (longest match wins)
  ['ksh', ['क्ष']],
  ['dny', ['ज्ञ']],
  ['gny', ['ज्ञ']],
  ['chh', ['छ']],
  ['kh', ['ख']],
  ['gh', ['घ']],
  ['ch', ['च', 'छ']],
  ['jh', ['झ']],
  ['th', ['थ', 'ठ']],
  ['dh', ['ध', 'ढ']],
  ['ph', ['फ']],
  ['bh', ['भ']],
  ['sh', ['श', 'ष']],
  // Single letters
  ['k', ['क', 'ख']],
  ['c', ['च', 'क']],
  ['g', ['ग', 'घ']],
  ['j', ['ज', 'झ']],
  ['t', ['त', 'ट', 'थ', 'ठ']],
  ['d', ['द', 'ड', 'ध', 'ढ']],
  ['n', ['न', 'ण']],
  ['p', ['प', 'फ']],
  ['f', ['फ']],
  ['b', ['ब', 'भ']],
  ['m', ['म']],
  ['y', ['य']],
  ['r', ['र']],
  ['l', ['ल', 'ळ']],
  ['v', ['व']],
  ['w', ['व']],
  ['s', ['स', 'श', 'ष']],
  ['h', ['ह']],
  ['a', ['अ']],
  ['i', ['इ']],
  ['u', ['उ']],
  ['e', ['ए']],
  ['o', ['ओ']],
];

const DEVANAGARI_CONSONANTS = new Set<string>([
  'क', 'ख', 'ग', 'घ', 'ङ',
  'च', 'छ', 'ज', 'झ', 'ञ',
  'ट', 'ठ', 'ड', 'ढ', 'ण',
  'त', 'थ', 'द', 'ध', 'न',
  'प', 'फ', 'ब', 'भ', 'म',
  'य', 'र', 'ल', 'व', 'श', 'ष', 'स', 'ह', 'ळ',
  'क्ष', 'ज्ञ',
]);

const DEVANAGARI_VOWEL_BASES = new Set<string>([
  'अ', 'आ', 'इ', 'ई', 'उ', 'ऊ', 'ए', 'ऐ', 'ओ', 'औ', 'अं', 'अः', 'अॅ', 'ऑ',
]);

export function buildChaudakhadi(base: string): string[] {
  if (DEVANAGARI_VOWEL_BASES.has(base)) {
    return [...VOWEL_CHAUDAKHADI];
  }
  return CHAUDAKHADI_MATRAS.map((m) => `${base}${m}`);
}

export interface ChaudakhadiSuggestion {
  /** Base consonants/vowels matching the trailing typed character(s) */
  bases: string[];
  /** Number of trailing characters to replace when the user taps a Chaudakhadi pill */
  replaceLen: number;
}

/**
 * Inspects the end of the search query and returns matching Marathi Chaudakhadi
 * base consonant(s) + how many trailing characters tapping a pill should replace.
 */
export function getChaudakhadiForQuery(query: string): ChaudakhadiSuggestion | null {
  if (!query || query.endsWith(' ')) return null;
  const trimmed = query;

  // 1. Check trailing English letters (e.g., "g", "kh", "गh")
  const latinMatch = trimmed.match(/([a-zA-Z]{1,3})$/);
  if (latinMatch) {
    const tail = latinMatch[1].toLowerCase();
    for (const [key, bases] of LATIN_TO_CONSONANTS) {
      if (tail.endsWith(key)) {
        return { bases: [...bases], replaceLen: key.length };
      }
    }
  }

  // 2. Check trailing Devanagari consonant + optional matra/anusvara (so user can switch ग -> गु -> गू)
  const devMatch = trimmed.match(/([\u0915-\u0939\u0958-\u095F]|क्ष|ज्ञ)([\u093E-\u094C\u0902\u0903\u0945\u0949]?)$/);
  if (devMatch) {
    const base = devMatch[1];
    if (DEVANAGARI_CONSONANTS.has(base)) {
      return { bases: [base], replaceLen: devMatch[0].length };
    }
  }

  return null;
}

/**
 * Strips Devanagari vowel matras & anusvara so "गुहु" (guhu) and "गहू" (gahu)
 * both normalize to the same consonant skeleton ("गह").
 */
export function stripMarathiMatras(s: string): string {
  return (s || '')
    .replace(/[\u093E-\u094D\u0901-\u0903\u0945\u0949\u0962\u0963]/g, '')
    .replace(/[अआइईउऊएऐओऔ]/g, '')
    .trim();
}
