// Kartenerkennung über Google Gemini. Der Schlüssel liegt nur auf diesem Gerät.
// Gemini liest nur ab, was auf der Karte steht. Die Preise kommen nie von der KI, sondern von TCGdex.

const KEY_STORE = 'karten.geminiKey';
const MODEL_STORE = 'karten.geminiModel';
const PFLANZPATE_KEY = 'pflanzen.geminiKey';
const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models/';

export const MODELS = [
  { id: 'gemini-3.6-flash', label: 'Gemini 3.6 Flash (empfohlen)' },
  { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash (neuer, öfter überlastet)' },
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite (schneller, einfacher)' },
];
export const modelName = (id) => (MODELS.find((m) => m.id === id)?.label || id).replace(/\s*\(.*\)$/, '');

const store = {
  get(k) { try { return localStorage.getItem(k) || ''; } catch { return ''; } },
  set(k, v) { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch { /* Speicher nicht verfügbar */ } },
};

export const getKey = () => store.get(KEY_STORE);
export const setKey = (v) => store.set(KEY_STORE, (v || '').trim());
export const hasKey = () => !!getKey();
export const getModel = () => store.get(MODEL_STORE) || MODELS[0].id;
export const setModel = (v) => store.set(MODEL_STORE, (v || '').trim());
// Läuft Pflanzpate auf derselben Adresse (schollini.github.io), kann der Schlüssel übernommen werden
export const pflanzpateKey = () => {
  const k = store.get(PFLANZPATE_KEY);
  return k && k !== getKey() ? k : '';
};

export class AiError extends Error {}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1]);
    r.onerror = () => reject(new AiError('Das Foto konnte nicht gelesen werden.'));
    r.readAsDataURL(blob);
  });
}

async function call(body, signal, model = getModel(), key = getKey()) {
  if (!key) throw new AiError('Es ist noch kein Gemini-Schlüssel eingetragen. Du findest die Einstellung im Profil.');
  let res;
  try {
    res = await fetch(`${ENDPOINT}${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify(body),
      signal,
    });
  } catch (ex) {
    if (ex.name === 'AbortError') throw new AiError('Die KI hat zu lange gebraucht. Versuch es noch einmal.');
    throw new AiError('Keine Verbindung zur KI. Prüf deine Internetverbindung.');
  }
  let data = null;
  try { data = await res.json(); } catch { /* leere Antwort */ }
  if (!res.ok) {
    const msg = data?.error?.message || '';
    const err = new AiError(explainError(res.status, msg, model));
    err.status = res.status;
    err.raw = msg;
    throw err;
  }
  return data;
}

function explainError(status, msg, model) {
  const m = msg.toLowerCase();
  if (m.includes('api key not valid') || m.includes('api_key_invalid') || status === 401) return 'Der Gemini-Schlüssel ist ungültig. Prüf ihn im Profil.';
  if (status === 429) return 'Das kostenlose Kontingent ist gerade aufgebraucht. Versuch es in ein paar Minuten wieder oder wähl im Profil ein anderes Modell.';
  if (status === 404) return `Das Modell „${model}“ ist nicht verfügbar. Wähl im Profil ein anderes Modell.`;
  if (status === 403 && m.includes('location')) return 'Die KI ist von deinem Standort aus gerade nicht erreichbar.';
  if (status === 403) return 'Der Gemini-Schlüssel hat keine Berechtigung. Erstell unter aistudio.google.com einen neuen Schlüssel.';
  if (status >= 500) return 'Bei Google gibt es gerade eine Störung. Versuch es gleich noch einmal.';
  return `Die KI-Anfrage ist fehlgeschlagen (${status}). ${msg.slice(0, 200)}`.trim();
}

function textOf(data) {
  const cand = data?.candidates?.[0];
  const text = (cand?.content?.parts || []).map((p) => (p.thought ? '' : p.text || '')).join('');
  if (!text) {
    const reason = cand?.finishReason || data?.promptFeedback?.blockReason;
    throw new AiError(reason === 'SAFETY' ? 'Die KI hat dieses Foto abgelehnt. Versuch ein anderes Foto.' : 'Die KI hat keine Antwort geliefert. Versuch es noch einmal.');
  }
  return text;
}

function parseJson(text) {
  const clean = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  try {
    return JSON.parse(clean);
  } catch {
    const start = clean.indexOf('{');
    const end = clean.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try { return JSON.parse(clean.slice(start, end + 1)); } catch { /* unten */ }
    }
    throw new AiError('Die Antwort der KI war unvollständig. Versuch es noch einmal.');
  }
}

const sleep = (ms, signal) => new Promise((resolve, reject) => {
  const t = setTimeout(resolve, ms);
  signal?.addEventListener('abort', () => { clearTimeout(t); reject(new AiError('Die KI hat zu lange gebraucht. Versuch es noch einmal.')); }, { once: true });
});

const retryable = (ex) => ex instanceof AiError && (ex.status >= 500 || ex.status === 429 || ex.status === 404);

// Erst das gewählte Modell (bei Serverfehler zweimal), danach die anderen.
async function withFallback(run, signal) {
  const first = getModel();
  const order = [first, ...MODELS.map((m) => m.id).filter((id) => id !== first)];
  let lastErr;
  for (const model of order) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        return { data: await run(model), model };
      } catch (ex) {
        lastErr = ex;
        if (!retryable(ex)) throw ex;
        if (ex.status === 404 || ex.status === 429) break;
        if (attempt === 0) await sleep(2000, signal);
      }
    }
  }
  if (lastErr instanceof AiError) lastErr.message = `Keines der KI-Modelle hat geantwortet. ${lastErr.message}`;
  throw lastErr;
}

// ---------- Karte erkennen

const LANG_CODES = ['de', 'en', 'fr', 'it', 'es', 'pt', 'nl', 'pl', 'ja', 'ko', 'zh-tw', 'zh-cn', 'id', 'th', 'ru', 'unknown'];

const SCHEMA = {
  type: 'object',
  properties: {
    isCard: { type: 'boolean', description: 'true, wenn eine Pokémon-Sammelkarte zu sehen ist' },
    name: { type: 'string', description: 'Kartenname genau wie aufgedruckt, mit Zusatz wie ex, V, VMAX, VSTAR, GX' },
    nameEn: { type: 'string', description: 'Der englische Name derselben Karte, z. B. Charizard ex für Glurak-ex' },
    language: { type: 'string', enum: LANG_CODES, description: 'Sprache des Kartentexts' },
    number: { type: 'string', description: 'Sammlernummer vor dem Schrägstrich, genau wie aufgedruckt, z. B. 025, TG05, GG12, SWSH050' },
    total: { type: 'string', description: 'Zahl nach dem Schrägstrich, z. B. 165. Leer, wenn keine da ist' },
    setCode: { type: 'string', description: 'Aufgedrucktes Set-Kürzel unten links, z. B. PAL, SVI, MEW, OBF. Leer, wenn keins da ist' },
    setName: { type: 'string', description: 'Englischer Name der Erweiterung, falls bekannt, z. B. Paldea Evolved' },
    hp: { type: 'integer', description: 'KP der Karte, 0 bei Trainer- und Energiekarten' },
    finish: { type: 'string', enum: ['normal', 'holo', 'reverse', 'unknown'], description: 'holo: nur das Bild glänzt; reverse: der Rahmen und Hintergrund glänzen, das Bild nicht' },
    box: { type: 'array', items: { type: 'integer' }, description: 'Umriss der Karte im Foto als [ymin, xmin, ymax, xmax], jeweils 0 bis 1000' },
    corners: { type: 'array', items: { type: 'integer' }, description: 'Die vier Ecken der Karte als 8 Zahlen [y, x, y, x, y, x, y, x] von 0 bis 1000: oben links, oben rechts, unten rechts, unten links der aufrecht gelesenen Karte (Name oben)' },
    problem: { type: 'string', description: 'Kurzer Hinweis auf Deutsch, falls etwas nicht lesbar ist, z. B. Die Nummer unten ist verdeckt. Sonst leer' },
  },
  required: ['isCard', 'name', 'nameEn', 'language', 'number', 'total', 'setCode', 'setName', 'hp', 'finish', 'box', 'corners', 'problem'],
};

const PROMPT = [
  'Du siehst ein Foto einer Pokémon-Sammelkarte (Pokémon TCG). Lies die Angaben genau so ab, wie sie gedruckt sind.',
  '- name: der Kartenname oben auf der Karte, in der Sprache der Karte, mit Zusätzen wie „ex“, „V“, „VMAX“, „VSTAR“, „GX“ oder „Mega“. Bei Trainer- und Energiekarten der Titel der Karte.',
  '- nameEn: derselbe Name auf Englisch. Übersetze Pokémon-Namen in ihre offiziellen englischen Namen (z. B. Glurak → Charizard, Pikachu → Pikachu).',
  '- language: die Sprache, in der die Karte gedruckt ist. Entscheide nach dem Fließtext (Attacken, Fähigkeiten, Regeltext, „KP“ oder „HP“), nicht nach dem Namen, denn viele Namen wie „Pikachu“ sind in allen Sprachen gleich. Deutsch erkennst du z. B. an „KP“ und „Schwäche“, Englisch an „HP“ und „Weakness“.',
  '- number und total: die Sammlernummer steht meist unten links oder unten rechts, z. B. „025/165“. number ist der Teil vor dem Schrägstrich, total der Teil danach. Bei Promokarten ohne Schrägstrich ist total leer.',
  '- setCode: das kleine Kürzel aus drei Buchstaben neben der Nummer (z. B. „PAL“, „SVI“, „TEF“). Ältere Karten haben nur ein Symbol, dann leer lassen.',
  '- finish: Schau auf den Glanz. Glänzt der Rahmen bzw. Hintergrund um das Bild, ist es „reverse“. Glänzt nur das Bild, ist es „holo“. Kein Glanz: „normal“. Unsicher: „unknown“.',
  '- box: der Umriss der ganzen Karte im Foto.',
  '- corners: die vier Ecken der Karte möglichst genau auf der äußeren Kante, damit die App alles außerhalb der Karte wegschneiden und die Karte gerade ziehen kann. Liegt die Karte schräg oder gedreht im Bild, gib die Ecken trotzdem so an, wie die Karte aufrecht gelesen wird: oben links ist die Ecke links neben dem Kartennamen.',
  '- Rate keine Zahlen. Ist die Nummer nicht lesbar, lass number leer und schreib in problem, was fehlt.',
  '- Ist keine Pokémon-Karte zu sehen, setze isCard auf false und lass die übrigen Felder leer bzw. 0.',
].join('\n');

const s = (v) => (typeof v === 'string' ? v.trim() : '');

function normalize(raw) {
  const lang = LANG_CODES.includes(raw?.language) ? raw.language : 'unknown';
  const number = s(raw?.number).replace(/\s+/g, '').replace(/\/.*$/, '');
  let total = s(raw?.total).replace(/\D/g, '');
  if (!total && /\//.test(s(raw?.number))) total = s(raw.number).split('/')[1].replace(/\D/g, '');
  return {
    isCard: raw?.isCard !== false && !!s(raw?.name),
    name: s(raw?.name),
    nameEn: s(raw?.nameEn),
    language: lang,
    number,
    total,
    setCode: s(raw?.setCode).toUpperCase().replace(/[^A-Z0-9]/g, ''),
    setName: s(raw?.setName),
    hp: Number.isFinite(Number(raw?.hp)) ? Math.max(0, Math.round(Number(raw.hp))) : 0,
    finish: ['normal', 'holo', 'reverse'].includes(raw?.finish) ? raw.finish : 'unknown',
    box: Array.isArray(raw?.box) && raw.box.length === 4 ? raw.box.map(Number) : null,
    corners: Array.isArray(raw?.corners) && raw.corners.length === 8 && raw.corners.every((v) => Number.isFinite(Number(v))) ? raw.corners.map(Number) : null,
    problem: s(raw?.problem),
  };
}

export async function identifyCard(photoBlob, { timeoutMs = 90000 } = {}) {
  const imagePart = { inline_data: { mime_type: 'image/jpeg', data: await blobToBase64(photoBlob) } };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const run = async (model) => {
    try {
      return await call({
        contents: [{ role: 'user', parts: [imagePart, { text: PROMPT }] }],
        generationConfig: { responseMimeType: 'application/json', responseJsonSchema: SCHEMA, temperature: 0.1 },
      }, controller.signal, model);
    } catch (ex) {
      // Falls das Modell das Schema-Feld nicht kennt: Schema als Text mitgeben
      if (!(ex instanceof AiError) || ex.status !== 400) throw ex;
      return call({
        contents: [{ role: 'user', parts: [imagePart, { text: `${PROMPT}\n\nAntworte nur mit JSON nach diesem Schema:\n${JSON.stringify(SCHEMA)}` }] }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0.1 },
      }, controller.signal, model);
    }
  };
  try {
    const { data, model } = await withFallback(run, controller.signal);
    return { card: normalize(parseJson(textOf(data))), model };
  } finally {
    clearTimeout(timer);
  }
}

// Kurzer Test, ob ein Schlüssel funktioniert
export async function testKey(key) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);
  try {
    const { model } = await withFallback(
      (m) => call({ contents: [{ role: 'user', parts: [{ text: 'Antworte nur mit dem Wort: bereit' }] }] }, controller.signal, m, key),
      controller.signal,
    );
    return model;
  } finally {
    clearTimeout(timer);
  }
}
