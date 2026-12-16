/**
 * Nickname filter: rejects clearly inappropriate nicknames (sexual, vulgar, insults, hate,
 * obvious double meanings) and lets silly-but-harmless ones through.
 * A short local list answers instantly; Gemini Decision answers the rest when GEMINI_API_KEY is set.
 * Fail-open: on timeout, error or no key, only the local list applies (the host can still kick).
 */

/** Resolves true when the nickname is allowed. */
export type NicknameCheck = (nickname: string) => Promise<boolean>;

const DECISIONS_URL = 'https://generativelanguage.googleapis.com/v1beta/decisions';

/** Whole words (after normalize) that are never allowed. */
const BLOCKED_WORDS = new Set([
  'nete', 'netes', 'polla', 'pollas', 'pollon', 'chocho', 'cono', 'puta', 'puto', 'putas', 'putos',
  'follar', 'follando', 'pene', 'semen', 'corrida', 'pajillero', 'cipote', 'teta', 'tetas', 'culo',
  'zorra', 'cabron', 'gilipollas', 'subnormal', 'retrasado', 'maricon', 'sudaca', 'negrata',
  'nazi', 'hitler', 'mamahuevo', 'mamahuevos', 'chupapollas', 'hijoputa', 'hdp',
]);
/** Substrings (spaces removed) unambiguous enough to block anywhere. */
const BLOCKED_PARTS = ['chupapolla', 'mamahuevo', 'gilipolla', 'hijodeputa', 'hijoputa', 'hitler'];

const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', '$': 's' };

/** Lowercase, no accents (ñ becomes n), common leetspeak undone. */
export function normalize(nickname: string): string {
  return nickname
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[013457@$]/g, (c) => LEET[c] ?? c);
}

export function blockedLocally(nickname: string): boolean {
  const n = normalize(nickname);
  const words = n.split(/[^a-z]+/).filter(Boolean);
  if (words.some((w) => BLOCKED_WORDS.has(w))) return true;
  const compact = words.join('');
  return BLOCKED_PARTS.some((p) => compact.includes(p));
}

const INSTRUCTIONS =
  'Moderas apodos de un quiz en clase en España (alumnado de 18-20 años). Bloquea solo lo que daría ' +
  'vergüenza proyectar: apodos sexuales o vulgares (incluida jerga española como «ñete», «pollas» o ' +
  '«chocho»), insultos, odio o discriminación, y nombres que leídos en voz alta forman una frase sexual u ' +
  'ofensiva. Los juegos de palabras inocentes (como «Armando Bronca» o «Susana Oria») y los apodos tontos ' +
  'están permitidos. ¿Es este apodo claramente inapropiado? Apodo: ';
const CRITERIA = {
  true_description: 'Sexual, vulgar, insultante, discriminatorio, de odio, o un doble sentido sexual/ofensivo al leerlo en voz alta.',
  false_description: 'Nombre normal, apodo tonto o juego de palabras inocente, personaje, futbolista o gamer tag.',
};

export function createNicknameCheck(opts: {
  apiKey?: string;
  model?: string;
  /** Reject when P(inappropriate) >= threshold. Calibrated on real calls (one name per request): harmless <= 0.27, «Elena Nito» 0.43-0.57 (borderline), worse ones >= 0.69. */
  threshold?: number;
  timeoutMs?: number;
  fetch?: typeof fetch;
  log?: (msg: string) => void;
} = {}): NicknameCheck {
  const { apiKey, model = 'gemini-decision-2', threshold = 0.4, timeoutMs = 1500 } = opts;
  const doFetch = opts.fetch ?? fetch;
  const log = opts.log ?? ((m: string) => console.warn(m));
  const cache = new Map<string, boolean>();

  async function askGemini(name: string): Promise<boolean | undefined> {
    try {
      const res = await doFetch(DECISIONS_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey! },
        body: JSON.stringify({
          model,
          input: 'Moderación de apodos para un quiz en clase.',
          questions: { bad: { type: 'noul', instructions: INSTRUCTIONS + '«' + name + '»', criteria: CRITERIA } },
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) {
        log(`Filtro de apodos: Gemini respondió HTTP ${res.status}; se acepta «${name}»`);
        return undefined;
      }
      const p = ((await res.json()) as any)?.answers?.bad?.noul;
      if (typeof p !== 'number') {
        log(`Filtro de apodos: respuesta de Gemini sin probabilidad; se acepta «${name}»`);
        return undefined;
      }
      return p < threshold;
    } catch (e) {
      log(`Filtro de apodos: Gemini no contestó (${(e as Error).name}); se acepta «${name}»`);
      return undefined;
    }
  }

  return async (nickname) => {
    const name = nickname.trim();
    if (!name) return true; // Game.join rejects empty names itself.
    if (blockedLocally(name)) return false;
    if (!apiKey) return true;
    const key = normalize(name);
    const hit = cache.get(key);
    if (hit !== undefined) return hit;
    const ok = await askGemini(name);
    if (ok === undefined) return true; // not cached: try Gemini again next time
    if (cache.size > 5000) cache.clear();
    cache.set(key, ok);
    return ok;
  };
}
