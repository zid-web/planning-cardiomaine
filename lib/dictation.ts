/**
 * Dictée : le navigateur transcrit une lettre isolée par un mot (« B » → « baie », « G » → « j'ai »,
 * « O » → « eau »). Le texte est corrigé avant d'être montré à l'admin puis interprété.
 *
 * - SURE : mots sans usage dans une consigne de planning, corrigés partout ;
 * - CONTEXT : mots courants (« à », « cas », « des »…), corrigés seulement à la place d'un médecin
 *   (après « mets », « retire », « docteur »…, ou devant « est », « remplace »…).
 * Une correction déjà faite n'est jamais modifiée par un second passage.
 */
const SURE: Record<string, string[]> = {
  B: ["baie", "baies", "bée", "bées", "bé", "bés", "bébé", "bébés", "bb", "bey"],
  P: ["pé", "pés"],
  T: ["thé", "thés", "té", "tés"],
  D: ["dé", "dés"],
  G: ["gé", "geai", "geais", "jet", "jets"],
  V: ["vé", "vés"],
  K: ["ka", "kas"],
  H: ["hache", "haches", "ache", "hash"],
  M: ["aime", "aimes", "aiment", "emme"],
  S: ["esse", "esses", "aisse", "ès"],
  R: ["erre", "ère", "ères"],
  Z: ["zed", "zède", "zèdes", "zaid"],
  O: ["eau", "eaux", "ô"],
  U: ["hue", "hues"],
  Y: ["i grec", "igrec", "y grec"],
  W: ["double v", "double vé", "double ve", "double-v", "double-vé", "double-ve", "double vais", "double vie", "double vez"],
  FV: ["f v", "f vé", "ef v", "ef vé", "effe v", "effe vé", "effet v", "effet vé", "f. v."],
  CH: ["c h", "c hache", "cé hache", "c'est hache", "ses haches", "ces haches", "c. h."],
  DAAS: ["das", "dass", "daas", "d'as", "daace"],
  Val: ["val", "vale", "valle"],
  Véro: ["vero", "véro", "véros", "véreau"],
  Laura: ["laura", "lora", "l'aura", "laurat"],
}

const CONTEXT: Record<string, string[]> = {
  A: ["a", "à", "ah", "ha", "as"],
  B: ["b", "bai", "bah", "beh", "bez"],
  P: ["p", "paie", "paye", "paies", "paix", "pet", "pays"],
  T: ["t", "tes", "t'es", "taie"],
  D: ["d", "des", "dès"],
  G: ["g", "j'ai", "jai", "j", "gai"],
  V: ["v", "vais", "vez"],
  K: ["k", "cas", "car"],
  H: ["h", "ash"],
  M: ["m", "hem", "même"],
  S: ["s", "est-ce", "es", "ace", "est ce"],
  R: ["r", "air", "airs", "aire", "er", "hère"],
  Z: ["z", "aide", "aides"],
  O: ["o", "au", "aux", "oh", "haut", "hauts", "os"],
  U: ["u", "eu", "eue", "hu", "ue"],
  I: ["i", "hi"],
  Y: ["y"],
  W: ["w"],
}

/** Sigles épelés : regroupés d'abord, sinon « l f b » donnerait le médecin B. */
const ACRONYMS: Array<[RegExp, string]> = [
  ["(?:l|elle|elles|aile|ailes)[\\s.-]*(?:f|ef|effe|effes|effet)[\\s.-]*(?:b|bé|bée|baie|baies|bébé)", "LFB"],
  ["(?:p|pé)[\\s.-]*(?:s|esse|est-ce)[\\s.-]*(?:s|esse|est-ce)[\\s.-]*(?:l|elle)", "PSSL"],
  ["(?:p|pé)[\\s.-]+(?:s|esse|est-ce)[\\s.-]*(?:s|esse|est-ce)", "PSS"],
  ["(?:n|haine|enne)[\\s.-]+(?:c|cé|ses|c'est)[\\s.-]*(?:t|té|thé)", "NCT"],
  ["(?:i|hi)[\\s.-]+(?:r|air|erre)[\\s.-]*(?:m|aime|emme)", "IRM"],
  ["(?:a|à|ah)[\\s.-]+(?:t|té|thé)[\\s.-]*(?:l|elle)", "ATL"],
  ["(?:e|eux|euh)[\\s.-]+(?:t|té|thé)[\\s.-]*(?:t|té|thé)", "ETT"],
  ["(?:e|eux|euh)[\\s.-]+(?:e|eux|euh)", "EE"],
].map(([p, to]) => [new RegExp(`(^|[\\s,;:(])${p}(?=$|[\\s,;:.!?)])`, "gi"), to])

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+")
const alt = (words: string[]) => [...words].sort((x, y) => y.length - x.length).map(esc).join("|")
const invert = (...maps: Record<string, string[]>[]) =>
  new Map(maps.flatMap((m) => Object.entries(m).flatMap(([code, words]) => words.map((w) => [w, code] as const))))

const SURE_CODE = invert(SURE)
const ANY_CODE = invert(CONTEXT, SURE)
const codeOf = (map: Map<string, string>, heard: string) => map.get(heard.toLowerCase().replace(/’/g, "'").replace(/\s+/g, " "))

const START = "(^|[\\s,;:(])"
const END = "(?=$|[\\s,;:.!?)])"
const SURE_RE = new RegExp(`${START}(${alt([...SURE_CODE.keys()])})${END}`, "gi")
const ANY = alt([...ANY_CODE.keys()])

const ACTION =
  "(?:re)?mets?|(?:re)?mettre|(?:re)?mettez|(?:re)?place[rz]?|ajoute[rz]?|affecte[rz]?|retire[rz]?|enl[eè]ve[rz]?|enlever|supprime[rz]?|lib[eéè]re[rz]?|remplace[rz]?"
const TITLE = "(?:le\\s+|la\\s+)?(?:docteure?|dr\\.?|m[eé]decin)"
/** Ce qui suit un médecin : écarte « mets à la garde », « retire des gardes ». */
const AFTER_CODE =
  "(?=\\s*$|\\s*[,;.]|\\s+d['’]|\\s+(?:de|du|en|à|au|aux|sur|dans|comme|est|sera|n['’]est|ne|fait|fera|remplace|prend|par|pour|et|le|matin|visite|garde|astreinte|coro|jeudi|lundi|mardi|mercredi|vendredi|samedi|dimanche|demain)(?![a-zà-ÿ]))"
const AFTER_ACTION = new RegExp(`((?:^|[\\s,;])(?:(?:${ACTION})(?:\\s+${TITLE})?|${TITLE}|place\\s+(?:de|du)|par))\\s+(${ANY})${AFTER_CODE}`, "gi")
const BEFORE_VERB = new RegExp(
  `(^|[,;.]\\s*|\\b(?:que|puis|ensuite|demain|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\\s+)(${ANY})(?=\\s+(?:remplace|est\\s|sera\\b|n['’]est|ne\\s|fait\\b|fera\\b|prend|absent|indispo|en\\s+(?:cong|vac|garde|visite|coro|rythmo)|de\\s+garde|d['’]astreinte|[àa]\\s+la\\s+place|et\\s))`,
  "gi",
)
const CODE = "[A-Z]|FV|CH|DAAS|Val|Véro|Laura"
const LISTED = new RegExp(`((?:^|[\\s,;(])(?:${CODE})\\s+et)\\s+(${ANY})${AFTER_CODE}`, "g")
const SPELLED = new RegExp(`${START}(${ANY})\\s+comme\\s+([a-zà-ÿ]+)${END}`, "gi")
const LETTERS = new Set("ABDGHIKMOPRSTUVWYZ")
const NOT_A_SPELLING = /^(garde|astreinte|visite|coro|m[eé]decin|d['’]habitude|pr[eé]vu|avant|hier)/i

export function normalizeDictation(raw: string): string {
  let text = (raw || "").replace(/\s+/g, " ").trim()
  if (!text) return ""
  for (const [re, to] of ACRONYMS) text = text.replace(re, `$1${to}`)
  // « B comme Bernard » : l'initiale du mot tranche
  text = text.replace(SPELLED, (whole, before: string, _heard: string, word: string) => {
    const letter = word.normalize("NFD")[0].toUpperCase()
    return LETTERS.has(letter) && !NOT_A_SPELLING.test(word) ? `${before}${letter}` : whole
  })
  const fix = (map: Map<string, string>) => (whole: string, before: string, heard: string) => {
    const code = codeOf(map, heard)
    if (!code) return whole
    const gap = whole.slice(before.length, whole.length - heard.length)
    return `${before}${gap}${code}`
  }
  text = text.replace(AFTER_ACTION, fix(ANY_CODE)).replace(BEFORE_VERB, fix(ANY_CODE))
  // Deux passages : deux mots voisins partagent l'espace qui les sépare
  text = text.replace(SURE_RE, fix(SURE_CODE)).replace(SURE_RE, fix(SURE_CODE))
  return text.replace(LISTED, fix(ANY_CODE))
}

const HAS_CODE = new RegExp(`(?:^|[\\s,;(])(?:${CODE})(?=$|[\\s,;.)])`)

/** Parmi les transcriptions proposées par le navigateur, la première où un médecin est reconnu. */
export function pickTranscript(alternatives: string[]): string {
  return alternatives.find((t) => HAS_CODE.test(normalizeDictation(t))) ?? alternatives[0] ?? ""
}
