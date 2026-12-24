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

export function cleanKey(raw) {
  const s = String(raw ?? '')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF\u00A0]/g, '')
    .trim();
  const m = s.match(/AIza[0-9A-Za-z_-]{20,}/);
  if (m) return m[0];
  return s.replace(/["'`„“‚‘«»\s]+/g, '');
}
export const looksLikeKey = (k) => /^AIza[0-9A-Za-z_-]{25,}$/.test(cleanKey(k));

export const getKey = () => cleanKey(store.get(KEY_STORE));
export const setKey = (v) => {
  if (cleanKey(v) !== getKey()) store.set('karten.aiExhausted', ''); // neuer Schlüssel, neues Tageslimit
  store.set(KEY_STORE, cleanKey(v));
};
export const hasKey = () => !!getKey();
export const getModel = () => store.get(MODEL_STORE) || MODELS[0].id;
export const setModel = (v) => store.set(MODEL_STORE, (v || '').trim());
// Läuft Cultor Flora (früher Pflanzpate) auf derselben Adresse (schollini.github.io), kann der Schlüssel übernommen werden
export const pflanzpateKey = () => {
  const k = cleanKey(store.get(PFLANZPATE_KEY));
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

// Ist Google überlastet, kommt auf manche Anfragen gar keine Antwort. Dann nicht ewig warten,
// sondern nach dieser Zeit abbrechen und gleich das nächste Modell fragen.
const STALL_MS = { single: 45000, multi: 70000 };

async function call(body, signal, model = getModel(), key = getKey(), stallMs = STALL_MS.single) {
  const cleaned = cleanKey(key);
  if (!cleaned) throw new AiError('Es ist noch kein Gemini-Schlüssel eingetragen. Du findest die Einstellung im Profil unter dem Zahnrad.');
  if (!/^[\x21-\x7E]+$/.test(cleaned)) throw new AiError('Der Gemini-Schlüssel enthält ungültige Zeichen. Bitte kopiere ihn erneut aus Google AI Studio.');
  let res;
  const own = new AbortController();
  const stop = () => own.abort();
  signal?.addEventListener('abort', stop, { once: true });
  let stalled = false;
  const stallTimer = setTimeout(() => { stalled = true; own.abort(); }, stallMs);
  try {
    res = await fetch(`${ENDPOINT}${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cleaned },
      body: JSON.stringify(body),
      signal: own.signal,
    });
  } catch (ex) {
    if (ex.name === 'AbortError' && stalled && !signal?.aborted) {
      const err = new AiError('Die KI von Google antwortet gerade nicht (überlastet). Versuch es gleich noch einmal.');
      err.status = 504;
      err.stalled = true;
      throw err;
    }
    if (ex.name === 'AbortError') throw new AiError('Die KI hat zu lange gebraucht. Versuch es noch einmal.');
    throw new AiError('Keine Verbindung zur KI. Prüf deine Internetverbindung.');
  } finally {
    clearTimeout(stallTimer);
    signal?.removeEventListener('abort', stop);
  }
  let data = null;
  try { data = await res.json(); } catch { /* leere Antwort */ }
  if (!res.ok) {
    const msg = data?.error?.message || '';
    const err = new AiError(explainError(res.status, msg, model));
    err.status = res.status;
    err.raw = msg;
    // Google nennt bei „Kontingent aufgebraucht“ oft, wie lange man warten soll (z. B. "34s")
    const delay = (data?.error?.details || []).map((d) => d?.retryDelay).find(Boolean);
    const sec = parseFloat(String(delay || ''));
    if (Number.isFinite(sec)) err.retryAfter = sec;
    // Tageslimit (kostenlos z. B. nur 20 Anfragen pro Modell und Tag): Modell für heute überspringen
    if (res.status === 429 && isDailyQuota(data)) {
      err.daily = true;
      markExhausted(model, sec);
      err.message = 'Das kostenlose Tageslimit von Google für die KI ist für heute aufgebraucht. Morgen geht es wieder.';
    }
    throw err;
  }
  return data;
}

function explainError(status, msg, model) {
  const m = msg.toLowerCase();
  if (m.includes('api key not valid') || m.includes('api_key_invalid') || status === 401) return 'Der Gemini-Schlüssel ist ungültig. Prüf ihn in den Einstellungen (Profil → Zahnrad).';
  if (status === 429) return 'Das kostenlose Kontingent ist gerade aufgebraucht. Versuch es in ein paar Minuten wieder oder wähl in den Einstellungen ein anderes Modell.';
  if (status === 404) return `Das Modell „${model}“ ist nicht verfügbar. Wähl in den Einstellungen ein anderes Modell.`;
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

// ---------- Tageslimit je Modell merken (bis Google es zurücksetzt)

const EXHAUSTED_STORE = 'karten.aiExhausted';
function isDailyQuota(data) {
  const ids = (data?.error?.details || []).flatMap((d) => (d?.violations || []).map((v) => String(v?.quotaId || '')));
  return ids.some((id) => /PerDay/i.test(id));
}
function exhaustedMap() {
  try { return JSON.parse(store.get(EXHAUSTED_STORE) || '{}') || {}; } catch { return {}; }
}
function markExhausted(model, retrySec) {
  const m = exhaustedMap();
  // Google nennt meist die Sekunden bis zum Zurücksetzen; sonst vorsichtshalber 6 Stunden
  const sec = Number.isFinite(retrySec) && retrySec > 0 ? Math.min(retrySec, 26 * 3600) : 6 * 3600;
  m[model] = Date.now() + sec * 1000;
  store.set(EXHAUSTED_STORE, JSON.stringify(m));
}
const isExhausted = (model) => (exhaustedMap()[model] || 0) > Date.now();
// Neuer Schlüssel: alte Merker gelten nicht mehr
export function clearExhausted() { store.set(EXHAUSTED_STORE, ''); }
// 0, wenn ein passendes Modell frei ist; sonst der Zeitpunkt (ms), ab dem das erste wieder frei ist
// (Auch im Stapel zählt Flash-Lite mit: Es springt ein, wenn die anderen für heute aufgebraucht sind.)
export function freeAt() {
  const ids = MODELS.map((m) => m.id);
  const m = exhaustedMap();
  const times = ids.map((id) => ((m[id] || 0) > Date.now() ? m[id] : 0));
  return times.some((t) => !t) ? 0 : Math.min(...times);
}

const retryable = (ex) => ex instanceof AiError && (ex.status >= 500 || ex.status === 429 || ex.status === 404);

// Überlastete Modelle (Google meldet „high demand“ oder antwortet gar nicht) kommen für ein paar Minuten
// ans Ende der Reihe. Sonst wartet jeder Scan aufs Neue über eine Minute auf dasselbe Modell.
const BUSY_MS = 5 * 60000;
const busyUntil = new Map();
const isBusy = (id) => (busyUntil.get(id) || 0) > Date.now();
// Antwortet ein Modell nach dieser Zeit noch nicht, zusätzlich das nächste fragen. Die erste Antwort zählt.
const HEDGE_MS = { single: 12000, multi: 16000 };

// Erst das gewählte Modell, danach die anderen. Nach einem Serverfehler kommt ein Modell am Ende noch einmal dran.
// strong: nicht auf das einfachere Modell (Flash-Lite) ausweichen, das Karten schlechter liest.
// Dann lieber mit „Kontingent aufgebraucht“ abbrechen, und der Stapel wartet.
const isLite = (id) => /lite/i.test(id);
async function withFallback(run, signal, { strong = false, hedgeMs = HEDGE_MS.single } = {}) {
  const first = getModel();
  let all = [first, ...MODELS.map((m) => m.id).filter((id) => id !== first && !(strong && isLite(id)))];
  // Sind die stärkeren Modelle für heute aufgebraucht, darf auch im Stapel Flash-Lite lesen, statt dass
  // alles bis morgen wartet. Sicher bleibt es trotzdem: Automatisch gespeichert wird nur, was Name und
  // Nummer im Katalog eindeutig trifft, alles andere steht unter „Bitte prüfen“.
  if (strong && all.every((id) => isExhausted(id))) all = [...all, ...MODELS.map((m) => m.id).filter((id) => isLite(id) && !all.includes(id))];
  // Modelle mit aufgebrauchtem Tageslimit gar nicht erst fragen
  const free = all.filter((id) => !isExhausted(id));
  const order = [...free.filter((id) => !isBusy(id)), ...free.filter(isBusy)];
  if (!order.length) {
    const err = new AiError('Das kostenlose Tageslimit von Google für die KI ist für heute aufgebraucht. Morgen geht es wieder.');
    err.status = 429;
    err.daily = true;
    throw err;
  }
  let lastErr;
  let allDaily = true;
  const again = new Set();
  const ask = async (model) => {
    // Zweiter Versuch beim selben Modell: kurz warten, damit sich Google erholen kann
    if (again.has(model)) await sleep(2000, signal).catch(() => {});
    try {
      const data = await run(model);
      busyUntil.delete(model);
      return { model, data };
    } catch (ex) {
      if (ex.status >= 500) busyUntil.set(model, Date.now() + BUSY_MS);
      return { model, ex };
    }
  };
  const running = new Map(); // Modell → Antwort, die noch aussteht
  let next = 0;
  while (next < order.length || running.size) {
    if (!running.size) { running.set(order[next], ask(order[next])); next += 1; }
    let timer;
    const waits = [...running.values()];
    if (next < order.length) waits.push(new Promise((r) => { timer = setTimeout(r, hedgeMs, null); }));
    const hit = await Promise.race(waits);
    clearTimeout(timer);
    if (!hit) { running.set(order[next], ask(order[next])); next += 1; continue; }
    running.delete(hit.model);
    if (!hit.ex) {
      // Wer deutlich langsamer war als ein später gefragtes Modell, kommt beim nächsten Scan nach hinten
      for (const slow of running.keys()) if (order.indexOf(slow) < order.indexOf(hit.model)) busyUntil.set(slow, Date.now() + BUSY_MS);
      return { data: hit.data, model: hit.model };
    }
    lastErr = hit.ex;
    if (!retryable(hit.ex)) throw hit.ex;
    if (!hit.ex.daily) allDaily = false;
    // Serverfehler: noch einmal versuchen, aber erst, wenn alle anderen Modelle dran waren
    if (hit.ex.status >= 500 && !hit.ex.stalled && !again.has(hit.model)) { again.add(hit.model); order.push(hit.model); }
    // Gleich weiter mit dem nächsten Modell, auch wenn noch eines läuft
    if (next < order.length) { running.set(order[next], ask(order[next])); next += 1; }
  }
  if (lastErr instanceof AiError) {
    if (allDaily) lastErr.daily = true;
    else lastErr.message = `Keines der KI-Modelle hat geantwortet. ${lastErr.message}`;
  }
  throw lastErr;
}

// ---------- Karte erkennen

const LANG_CODES = ['de', 'en', 'fr', 'it', 'es', 'pt', 'nl', 'pl', 'ja', 'ko', 'zh-tw', 'zh-cn', 'id', 'th', 'ru', 'unknown'];

const SCHEMA = {
  type: 'object',
  properties: {
    isCard: { type: 'boolean', description: 'true, wenn eine Sammelkarte aus Pokémon, One Piece oder Yu-Gi-Oh! zu sehen ist' },
    game: { type: 'string', enum: ['pokemon', 'onepiece', 'yugioh', 'other'], description: 'Welches Sammelkartenspiel' },
    cardCode: { type: 'string', description: 'One Piece: Kartennummer unten rechts wie OP01-120, ST01-001, EB01-001, PRB01-001 oder P-001. Yu-Gi-Oh!: Set-Code wie LOB-DE001 oder RA01-EN054. Bei Pokémon leer' },
    rarityMark: { type: 'string', description: 'One Piece: das Seltenheitszeichen unten rechts bei der Kartennummer genau wie gedruckt, z. B. C, UC, R, SR, SEC, L, SP oder TR. Ist daneben oder darüber ein Stern gedruckt, häng ★ an, z. B. SR★. Sonst leer' },
    version: { type: 'string', enum: ['normal', 'parallel', 'sp', 'manga', 'promo', 'unknown'], description: 'One Piece: welche Ausgabe der Karte es ist. Andere Spiele: unknown' },
    power: { type: 'integer', description: 'One Piece: die große Kraft-Zahl (Power) oben rechts, z. B. 6000. Sonst 0' },
    altArt: { type: 'boolean', description: 'One Piece und Yu-Gi-Oh!: true bei Parallel-, Alternate- oder Manga-Art, also wenn die Karte anders gestaltet ist als die normale Version' },
    name: { type: 'string', description: 'Kartenname genau wie aufgedruckt; bei Pokémon mit Zusatz wie ex, V, VMAX, VSTAR, GX' },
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
    nameSide: { type: 'string', enum: ['oben', 'rechts', 'unten', 'links'], description: 'Zu welchem Rand des Fotos die Oberkante der Karte (mit dem Kartennamen) zeigt. oben: Karte liegt aufrecht. rechts: Der Name steht am rechten Rand des Fotos, die Schrift läuft von oben nach unten. unten: Karte steht kopf. links: Der Name steht am linken Rand, die Schrift läuft von unten nach oben.' },
    anniversary: { type: 'boolean', description: 'Pokémon: true, wenn auf einer sonst alten Karte (oder einem Nachdruck) ein kleines Jubiläums-Logo (z. B. 25 oder 30 Jahre, Pikachu-Kopf mit Zahl) aufgedruckt ist, wie bei den Classic-Collection-Nachdrucken. Sonst false' },
    problem: { type: 'string', description: 'Kurzer Hinweis auf Deutsch, falls etwas nicht lesbar ist, z. B. Die Nummer unten ist verdeckt. Sonst leer' },
    condition: { type: 'string', enum: ['MT', 'NM', 'EX', 'GD', 'LP', 'PL', 'PO', 'unknown'], description: 'Geschätzter Zustand nach der Cardmarket-Skala, nur nach dem, was auf dem Foto zu sehen ist' },
    conditionNote: { type: 'string', description: 'Ein kurzer Satz auf Deutsch, was am Zustand auffällt, z. B. Leicht weiße Kante oben rechts. Leer, wenn nichts auffällt oder nicht beurteilbar' },
  },
  required: ['isCard', 'game', 'cardCode', 'rarityMark', 'version', 'power', 'altArt', 'name', 'nameEn', 'language', 'number', 'total', 'setCode', 'setName', 'hp', 'finish', 'box', 'corners', 'nameSide', 'anniversary', 'problem', 'condition', 'conditionNote'],
};

const CARD_RULES = [
  '- game: „pokemon“, „onepiece“ oder „yugioh“. Eine andere Karte: „other“ und isCard false.',
  '- name: der Kartenname in der Sprache der Karte. Pokémon mit Zusätzen wie „ex“, „V“, „VMAX“, „VSTAR“, „GX“ oder „Mega“. Bei Trainer-, Energie-, Zauber- und Fallenkarten der Titel.',
  '- nameEn: derselbe Name auf Englisch (z. B. Glurak → Charizard, „Blauäugiger w. Drache“ → Blue-Eyes White Dragon).',
  '- language: die Sprache, in der die Karte gedruckt ist. Entscheide nach dem Fließtext, nicht nach dem Namen. Pokémon: „KP“ und „Schwäche“ = Deutsch, „HP“ und „Weakness“ = Englisch.',
  '- Pokémon: number und total aus der Sammlernummer unten, z. B. „025/165“ (number vor dem Schrägstrich, total danach; bei Promos ohne Schrägstrich total leer). setCode ist das kleine Kürzel aus drei Buchstaben daneben (z. B. „PAL“), bei älteren Karten leer. cardCode leer.',
  '- One Piece: cardCode ist die Kartennummer ganz unten rechts neben der Seltenheit, z. B. „OP01-120“, „ST10-001“, „EB01-012“, „PRB01-001“ oder „P-001“. Vorn stehen die Buchstaben OP, ST, EB oder PRB und zwei Ziffern, nach dem Bindestrich drei Ziffern. Die Schrift ist sehr klein: Lies jede Ziffer einzeln und verwechsle 0, 6, 8 und 9 sowie 1 und 7 nicht. Die Nummer steht auf Karten jeder Sprache in lateinischen Zeichen. number, total und setCode leer.',
  '- One Piece, name: der große Name unten in der Mitte, ohne die Zeile mit Typ oder Gruppe (z. B. „Straw Hat Crew“). nameEn in der offiziellen Schreibweise mit Punkten, z. B. „Monkey.D.Luffy“, „Portgas.D.Ace“, „Trafalgar Law“. Bei japanischen Karten übersetzt du den Namen.',
  '- One Piece, rarityMark und version: Schau genau auf das Seltenheitszeichen bei der Kartennummer. Steht dort zusätzlich ein Stern, ist es „parallel“. Steht dort „SP“ oder ist es ein Steckbrief (Wanted Poster), ist es „sp“. Besteht der Hintergrund aus Manga-Seiten in Schwarz-Weiß, ist es „manga“. Trägt die Karte einen Aufdruck wie „WINNER“, „FINALIST“, „PARTICIPANT“, „JUDGE“ oder ein Turnier-Logo, ist es „promo“. Sonst „unknown“, denn bei frühen Sets haben auch Parallel-Karten keinen Stern. Erfinde keinen Stern. Dass die Karte glänzt oder das Bild bis zum Rand geht, sagt nichts über die Ausgabe. altArt ist true bei „parallel“, „sp“ und „manga“.',
  '- One Piece, DON!!-Karten haben keine Kartennummer: name und nameEn „DON!! Card“, dahinter in Klammern die abgebildete Figur, z. B. „DON!! Card (Luffy)“. cardCode leer.',
  '- Yu-Gi-Oh!: cardCode ist der Set-Code rechts unter dem Bild (bei Pendel-Karten links unten), z. B. „LOB-DE001“, „MP23-EN045“ oder „SS01-DEA01“. Nicht die achtstellige Zahl unten links nehmen. Lies jede Ziffer einzeln. nameEn ist der offizielle englische Kartenname. number, total und setCode leer.',
  '- finish (nur Pokémon): Glänzt der Rahmen bzw. Hintergrund um das Bild, ist es „reverse“. Glänzt nur das Bild, „holo“. Kein Glanz: „normal“. Unsicher oder anderes Spiel: „unknown“.',
  '- hp: Pokémon-KP, sonst 0.',
  '- box und corners: der Umriss und die vier Ecken der Karte möglichst genau auf der äußeren Kante, damit die App die Karte bei Bedarf ausschneiden und gerade ziehen kann. Liegt die Karte schräg oder gedreht, gib die Ecken so an, wie die Karte aufrecht gelesen wird: oben links ist die Ecke links neben dem Kartennamen.',
  '- condition: Schätze den Zustand der Vorderseite nach der Cardmarket-Skala: MT (makellos), NM (höchstens winzige Spuren), EX (leichte Spuren an Kanten oder Ecken), GD (deutliche Spuren, kleine Kratzer), LP (sichtbar bespielt, weiße Kanten), PL (starke Gebrauchsspuren), PO (Knick, Riss, Wasserschaden). Achte auf weiße Stellen an Kanten und Ecken, Kratzer, Dellen und Knicke. Sei eher vorsichtig: Ohne sichtbare Mängel NM, nicht MT. Steckt die Karte in einer Hülle mit Spiegelungen, ist das Foto unscharf oder zu klein, dann „unknown“. conditionNote nennt kurz, was dir auffällt.',
  '- anniversary (nur Pokémon): true nur, wenn ein kleines Jubiläums-Logo (25 oder 30 Jahre) auf der Karte zu sehen ist, meist klein in der Ecke des Bildes oder am unteren Rand. Das gilt vor allem für Nachdrucke alter Karten („Classic Collection“, „Celebrations“, „30 Jahre“). Trage dann trotzdem Name, Nummer und Kartenzahl so ein, wie sie auf der Karte stehen. Im Zweifel false.',
  '- Rate keine Zahlen oder Codes. Ist etwas nicht lesbar, lass das Feld leer und schreib in problem, was fehlt.',
];

const PROMPT = [
  'Du siehst ein Foto einer Sammelkarte. Erkenne das Spiel (Pokémon, One Piece Card Game oder Yu-Gi-Oh!) und lies die Angaben genau so ab, wie sie gedruckt sind.',
  ...CARD_RULES,
  '- Ist keine Sammelkarte dieser drei Spiele zu sehen, setze isCard auf false und lass die übrigen Felder leer bzw. 0.',
].join('\n');

// ---------- Sealed-Produkte (Booster, Display, Elite-Trainer-Box, Tin …)

const SEALED_SCHEMA = {
  type: 'object',
  properties: {
    isSealed: { type: 'boolean', description: 'Ist ein verpacktes Produkt eines der drei Spiele zu sehen (keine einzelne Karte)?' },
    game: { type: 'string', enum: ['pokemon', 'onepiece', 'yugioh', 'other'] },
    name: { type: 'string', description: 'Produktname, wie er auf der Verpackung steht (Originalsprache)' },
    nameEn: { type: 'string', description: 'Englischer Produktname, wie Cardmarket ihn führt, z. B. "Paldea Evolved Booster Box", "151 Elite Trainer Box", "Stellar Crown Booster", "Romance Dawn Booster Box", "Legacy of the Master Booster Box", "Rarity Collection 5 Booster Box", "Structure Deck: Dragons Collide"' },
    setName: { type: 'string', description: 'Offizieller englischer Name der Erweiterung, wie auf Cardmarket, z. B. "Paldea Evolved" (deutsch: Entwicklungen in Paldea), "Journey Together" (Reisegefährten); leer, wenn keine' },
    setCode: { type: 'string', description: 'Aufgedruckte Kennung der Erweiterung, z. B. One Piece "OP-09", "EB-02", "PRB-01" oder "ST-21". Leer, wenn keine zu sehen ist' },
    type: { type: 'string', enum: ['booster', 'display', 'etb', 'tin', 'blister', 'box', 'deck', 'special', 'other'] },
    language: { type: 'string', description: 'Sprache der Verpackung als Kürzel (de, en, fr, it, es, ja, ko, zh)' },
    condition: { type: 'string', enum: ['sealed', 'damaged', 'open', 'unknown'] },
    box: { type: 'array', items: { type: 'integer' }, description: '[ymin, xmin, ymax, xmax] des Produkts, 0–1000' },
    problem: { type: 'string' },
  },
  required: ['isSealed', 'game', 'name', 'nameEn', 'setName', 'setCode', 'type', 'language', 'condition', 'box', 'problem'],
};

const SEALED_RULES = [
  '- type: booster = einzelnes Booster-Päckchen; display = Karton mit vielen Boostern (Booster Box, meist 18, 20, 24 oder 36 Päckchen); etb = Elite-/Top-Trainer-Box; tin = Metalldose; blister = Plastikverpackung mit Booster und Promo; box = Kollektion, Premium- oder Geschenkbox; deck = Themen-, Struktur-, Starter- oder Battle-Deck; special = Special Edition; sonst other.',
  '- nameEn: so, wie das Produkt auf Cardmarket heißen würde: englischer Name der Erweiterung plus Art, z. B. „Paldea Evolved Booster Box“. Deutsche und japanische Namen übersetzt du in den offiziellen englischen Namen (Karmesin & Purpur = Scarlet & Violet, Top-Trainer-Box = Elite Trainer Box).',
  '- One Piece: Auf Boxen und Boostern steht eine Kennung wie „OP-09“ oder „[OP-09]“, auf Decks „ST-21“. Schreib sie in setCode. Der Name der Erweiterung steht groß daneben, z. B. „EMPERORS IN THE NEW WORLD“. „ONE PIECE CARD GAME“ allein ist nicht der Name.',
  '- Yu-Gi-Oh!: Der Name der Erweiterung oder des Decks steht groß auf der Front, z. B. „Quarter Century Stampede“ oder „Structure Deck: Blue-Eyes White Destiny“. „Yu-Gi-Oh! TRADING CARD GAME“, „KONAMI“, „1st Edition“ und die Zahl der Karten sind nicht der Name. Eine große römische Zahl hinter oder im Logo gehört dagegen zum Namen (z. B. II = 2, V = 5: „Rarity Collection 5“). Auch Mega-Tins und 25th-Anniversary-Boxen zählen dazu.',
  '- language: die Sprache, die auf der Verpackung steht. Bei japanischer Schrift ja, auch wenn der Titel englisch ist.',
  '- condition: sealed = Folie/Verpackung unbeschädigt zu sehen; damaged = beschädigt; open = geöffnet; unknown = nicht zu erkennen.',
];

// Mehrere Karten auf einem Foto: zuerst alle finden. Die App schneidet danach jede Karte
// in voller Auflösung aus und lässt unsichere Karten noch einmal einzeln lesen.
const MULTI_SCHEMA = {
  type: 'object',
  properties: {
    cards: { type: 'array', items: SCHEMA, description: 'Ein Eintrag je Karte, deren Vorderseite zu sehen ist, in Lesereihenfolge (Reihe für Reihe von oben links nach unten rechts)' },
    sealed: { type: 'array', items: SEALED_SCHEMA, description: 'Ein Eintrag je Verpackung (Booster, Booster-Box, Deck, Tin …), sonst leer' },
  },
  required: ['cards', 'sealed'],
};

const MULTI_PROMPT = [
  'Auf dem Foto liegen eine oder mehrere Sammelkarten (Pokémon, One Piece Card Game oder Yu-Gi-Oh!). Gib in cards für jede Karte, deren Vorderseite zu sehen ist, einen eigenen Eintrag, in Lesereihenfolge: Reihe für Reihe von oben links nach unten rechts. Vergiss keine Karte und zähl keine doppelt.',
  'Karten, die zum großen Teil verdeckt oder nur von hinten zu sehen sind, lässt du weg. Ist keine Karte zu sehen, ist cards leer.',
  'Lies bei jeder Karte die Angaben genau so ab, wie sie gedruckt sind:',
  ...CARD_RULES,
  '- box und corners beziehen sich immer auf das ganze Foto. Sie müssen genau diese eine Karte umschließen und dürfen keine Nachbarkarte mit einschließen.',
  'Verpackungen: Ist statt einer Karte ein verpacktes Produkt zu sehen (Booster-Päckchen, Booster-Box/Display, Deck, Tin, Trainer-Box oder andere Box, versiegelt oder geöffnet, von vorn, oben oder der Seite), kommt es in sealed und NICHT in cards. Figuren und Karten, die nur auf der Verpackung abgebildet sind, sind keine Karten. Eine einzelne Karte in Schutzhülle, Toploader oder Bewertungs-Case ist dagegen eine Karte. Ohne Verpackung ist sealed leer. Für jede Verpackung gilt:',
  ...SEALED_RULES,
  '- Sind die Karten klein und die Nummer nicht sicher lesbar, lass number, total und cardCode lieber leer: Die App schaut sich die Karte danach vergrößert an.',
].join('\n');

const s = (v) => (typeof v === 'string' ? v.trim() : '');

// Ausgabe einer One-Piece-Karte: Was gedruckt ist (Stern, „SP“), zählt mehr als die Einschätzung der KI
function versionOf(raw, mark) {
  if (raw?.game !== 'onepiece') return 'unknown';
  const v = raw?.version;
  if (v === 'manga' || v === 'promo') return v;
  if (/\bSP\b/.test(mark)) return 'sp';
  if (/[★☆*]|\bTR\b/.test(mark)) return v === 'sp' ? 'sp' : 'parallel';
  // Ohne Stern bleibt es offen: Parallel-Karten der frühen Sets (OP01 …) haben keinen, und geraten wäre teuer
  return v === 'sp' ? 'sp' : 'unknown';
}

function normalize(raw) {
  const mark = s(raw?.rarityMark).toUpperCase();
  const lang = LANG_CODES.includes(raw?.language) ? raw.language : 'unknown';
  const number = s(raw?.number).replace(/\s+/g, '').replace(/\/.*$/, '');
  let total = s(raw?.total).replace(/\D/g, '');
  if (!total && /\//.test(s(raw?.number))) total = s(raw.number).split('/')[1].replace(/\D/g, '');
  const game = ['pokemon', 'onepiece', 'yugioh'].includes(raw?.game) ? raw.game : raw?.game === 'other' ? 'other' : 'pokemon';
  return {
    isCard: raw?.isCard !== false && !!s(raw?.name) && game !== 'other',
    game: game === 'other' ? 'pokemon' : game,
    cardCode: s(raw?.cardCode).toUpperCase().replace(/\s+/g, ''),
    rarityMark: mark,
    version: versionOf(raw, mark),
    power: Number.isFinite(Number(raw?.power)) ? Math.max(0, Math.round(Number(raw.power))) : 0,
    altArt: raw?.altArt === true,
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
    rotation: { oben: 0, rechts: 90, unten: 180, links: 270 }[raw?.nameSide] ?? null,
    anniversary: raw?.anniversary === true,
    problem: s(raw?.problem),
    condition: ['MT', 'NM', 'EX', 'GD', 'LP', 'PL', 'PO'].includes(raw?.condition) ? raw.condition : '',
    conditionNote: s(raw?.conditionNote),
  };
}

export async function identifyCard(photoBlob, { timeoutMs = 140000, strong = false } = {}) {
  const imagePart = { inline_data: { mime_type: 'image/jpeg', data: await blobToBase64(photoBlob) } };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const run = async (model) => {
    try {
      return await call({
        contents: [{ role: 'user', parts: [imagePart, { text: PROMPT }] }],
        generationConfig: { responseMimeType: 'application/json', responseJsonSchema: SCHEMA, temperature: 0.1 },
      }, controller.signal, model, undefined, STALL_MS.single);
    } catch (ex) {
      // Falls das Modell das Schema-Feld nicht kennt: Schema als Text mitgeben
      if (!(ex instanceof AiError) || ex.status !== 400) throw ex;
      return call({
        contents: [{ role: 'user', parts: [imagePart, { text: `${PROMPT}\n\nAntworte nur mit JSON nach diesem Schema:\n${JSON.stringify(SCHEMA)}` }] }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0.1 },
      }, controller.signal, model, undefined, STALL_MS.single);
    }
  };
  try {
    const { data, model } = await withFallback(run, controller.signal, { strong });
    return { card: normalize(parseJson(textOf(data))), model };
  } finally {
    clearTimeout(timer);
  }
}

// Alle Karten auf einem Foto (bei einer Karte eine Liste mit einem Eintrag), dazu versiegelte Produkte.
export async function identifyCards(photoBlob, { timeoutMs = 220000, strong = false } = {}) {
  const imagePart = { inline_data: { mime_type: 'image/jpeg', data: await blobToBase64(photoBlob) } };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const run = async (model) => {
    try {
      return await call({
        contents: [{ role: 'user', parts: [imagePart, { text: MULTI_PROMPT }] }],
        generationConfig: { responseMimeType: 'application/json', responseJsonSchema: MULTI_SCHEMA, temperature: 0.1 },
      }, controller.signal, model, undefined, STALL_MS.multi);
    } catch (ex) {
      if (!(ex instanceof AiError) || ex.status !== 400) throw ex;
      return call({
        contents: [{ role: 'user', parts: [imagePart, { text: `${MULTI_PROMPT}\n\nAntworte nur mit JSON nach diesem Schema:\n${JSON.stringify(MULTI_SCHEMA)}` }] }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0.1 },
      }, controller.signal, model, undefined, STALL_MS.multi);
    }
  };
  try {
    const { data, model } = await withFallback(run, controller.signal, { strong, hedgeMs: HEDGE_MS.multi });
    const raw = parseJson(textOf(data));
    const list = Array.isArray(raw?.cards) ? raw.cards : Array.isArray(raw) ? raw : raw && typeof raw === 'object' && 'name' in raw ? [raw] : [];
    const sealed = (Array.isArray(raw?.sealed) ? raw.sealed : []).slice(0, 12).map(normalizeSealed).filter((x) => x.isSealed);
    return { cards: list.slice(0, 40).map(normalize).filter((c) => c.isCard), sealed, model };
  } finally {
    clearTimeout(timer);
  }
}

// Zweiter Blick auf mehrere einzelne Karten in EINER Anfrage (spart Tageslimit): jedes Bild ist eine
// ausgeschnittene, vergrößerte Karte. Liefert eine Liste in derselben Reihenfolge, oder null, wenn die
// Antwort nicht genau eine Karte je Bild enthält (dann lieber einzeln nachfragen).
const EACH_SCHEMA = { type: 'object', properties: { cards: { type: 'array', items: SCHEMA } }, required: ['cards'] };
const EACH_PROMPT = (n) => [
  `Du siehst ${n} einzelne Fotos, auf jedem genau eine Sammelkarte (Pokémon, One Piece Card Game oder Yu-Gi-Oh!). Die Fotos sind mit „Bild 1“ bis „Bild ${n}“ beschriftet.`,
  `Gib in cards genau ${n} Einträge, in derselben Reihenfolge wie die Bilder: Eintrag 1 für Bild 1 und so weiter. Lies jede Karte nur aus ihrem eigenen Bild.`,
  'Lies die Angaben genau so ab, wie sie gedruckt sind:',
  ...CARD_RULES,
  '- box und corners beziehen sich auf das jeweilige Bild.',
].join('\n');

export async function identifyEach(blobs, { timeoutMs = 220000, strong = false } = {}) {
  const parts = [];
  for (let i = 0; i < blobs.length; i += 1) {
    parts.push({ text: `Bild ${i + 1}:` });
    parts.push({ inline_data: { mime_type: 'image/jpeg', data: await blobToBase64(blobs[i]) } });
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const run = async (model) => {
    try {
      return await call({
        contents: [{ role: 'user', parts: [...parts, { text: EACH_PROMPT(blobs.length) }] }],
        generationConfig: { responseMimeType: 'application/json', responseJsonSchema: EACH_SCHEMA, temperature: 0.1 },
      }, controller.signal, model, undefined, STALL_MS.multi);
    } catch (ex) {
      if (!(ex instanceof AiError) || ex.status !== 400) throw ex;
      return call({
        contents: [{ role: 'user', parts: [...parts, { text: `${EACH_PROMPT(blobs.length)}\n\nAntworte nur mit JSON nach diesem Schema:\n${JSON.stringify(EACH_SCHEMA)}` }] }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0.1 },
      }, controller.signal, model, undefined, STALL_MS.multi);
    }
  };
  try {
    const { data, model } = await withFallback(run, controller.signal, { strong, hedgeMs: HEDGE_MS.multi });
    const raw = parseJson(textOf(data));
    const list = Array.isArray(raw?.cards) ? raw.cards : [];
    if (list.length !== blobs.length) return { cards: null, model };
    return { cards: list.map(normalize), model };
  } finally {
    clearTimeout(timer);
  }
}

// Schnelle, robuste Prüfung direkt gegen GET /v1beta/models (kein Token-Verbrauch,
// immun gegen Modell-503/429-Überlastung; wartet bei brandneuen Schlüsseln kurz auf Google-Aktivierung).
export async function testKey(rawKey, { onStatus = null } = {}) {
  const key = cleanKey(rawKey);
  if (!key) throw new AiError('Füg zuerst den Gemini-Schlüssel ein.');
  if (!/^[\x21-\x7E]+$/.test(key) || key.length < 20 || /^https?:\/\//i.test(key)) {
    throw new AiError('Das sieht nicht nach einem Gemini-Schlüssel aus. Er beginnt mit „AIza“ und hat etwa 39 Zeichen.');
  }
  const delays = [1500, 2500, 3500];
  const maxAttempts = looksLikeKey(key) ? delays.length + 1 : 2;
  let lastErr = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    if (attempt > 1) onStatus?.(attempt, maxAttempts);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=20', {
        method: 'GET',
        headers: { 'x-goog-api-key': key },
        signal: controller.signal,
      });
      if (res.ok || res.status === 429) return key;
      let data = null;
      try { data = await res.json(); } catch { /* leer */ }
      const msg = data?.error?.message || '';
      const err = new AiError(explainError(res.status, msg, getModel()));
      err.status = res.status;
      err.raw = msg;
      lastErr = err;
      const isLocation = res.status === 403 && /location/i.test(msg);
      const canRetry = !isLocation && (res.status >= 500 || (looksLikeKey(key) && (res.status === 400 || res.status === 401 || res.status === 403)));
      if (!canRetry || attempt >= maxAttempts) throw err;
    } catch (ex) {
      if (ex instanceof AiError) {
        lastErr = ex;
        if (attempt >= maxAttempts) throw ex;
      } else {
        lastErr = new AiError(ex?.name === 'AbortError'
          ? 'Google antwortet gerade langsam. Versuch es gleich noch einmal.'
          : 'Keine Verbindung zur KI. Prüf deine Internetverbindung.');
        if (attempt >= maxAttempts) throw lastErr;
      }
    } finally {
      clearTimeout(timer);
    }
    await sleep(delays[attempt - 1] || 2000);
  }
  throw lastErr || new AiError('Der Gemini-Schlüssel konnte nicht geprüft werden.');
}

// ---------- Sealed-Produkte: eigenes Foto der Verpackung

const SEALED_PROMPT = [
  'Du siehst ein Foto eines versiegelten Sammelkarten-Produkts (Pokémon, One Piece Card Game oder Yu-Gi-Oh!), zum Beispiel einen Booster, ein Display (Booster-Box), eine Elite-Trainer-Box (deutsch: Top-Trainer-Box), eine Tin-Box, einen Blister, eine Kollektion oder ein Deck.',
  '- Die Verpackung darf auch geöffnet, schräg, von oben oder von der Seite zu sehen sein.',
  ...SEALED_RULES,
  '- Rate nichts. Ist der Name nicht lesbar, beschreib in problem, was fehlt.',
  '- Ist kein solches Produkt zu sehen (z. B. eine einzelne Karte), setze isSealed auf false.',
].join('\n');

function normalizeSealed(r) {
  const game = ['pokemon', 'onepiece', 'yugioh'].includes(r?.game) ? r.game : 'pokemon';
  return {
    isSealed: r?.isSealed !== false && !!(s(r?.name) || s(r?.nameEn) || s(r?.setCode)) && r?.game !== 'other',
    game,
    name: s(r?.name),
    nameEn: s(r?.nameEn),
    setName: s(r?.setName),
    setCode: s(r?.setCode).toUpperCase().replace(/[^A-Z0-9-]/g, ''),
    type: s(r?.type) || 'other',
    language: s(r?.language).toLowerCase().slice(0, 2),
    condition: ['sealed', 'damaged', 'open'].includes(r?.condition) ? r.condition : '',
    box: Array.isArray(r?.box) && r.box.length === 4 ? r.box.map(Number) : null,
    problem: s(r?.problem),
  };
}

export async function identifySealed(photoBlob, { timeoutMs = 90000 } = {}) {
  const imagePart = { inline_data: { mime_type: 'image/jpeg', data: await blobToBase64(photoBlob) } };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const run = (model) => call({
    contents: [{ role: 'user', parts: [imagePart, { text: SEALED_PROMPT }] }],
    generationConfig: { responseMimeType: 'application/json', responseJsonSchema: SEALED_SCHEMA, temperature: 0.1 },
  }, controller.signal, model, undefined, STALL_MS.single);
  try {
    const { data } = await withFallback(run, controller.signal);
    const r = parseJson(textOf(data)) || {};
    return normalizeSealed(r);
  } finally {
    clearTimeout(timer);
  }
}

// Zweiter Schritt: Die KI wählt mit dem Foto aus einer Vorauswahl echter Katalog-Namen (Cardmarket, englisch).
// So passen auch deutsche Verpackungen und Produkte, die Cardmarket anders benennt.
const PICK_SCHEMA = {
  type: 'object',
  properties: {
    best: { type: 'integer', description: 'Nummer des Eintrags, der genau dieses Produkt ist, sonst -1' },
    others: { type: 'array', items: { type: 'integer' }, description: 'Bis zu 3 weitere Nummern, die es auch sein könnten, wahrscheinlichste zuerst' },
    sure: { type: 'boolean', description: 'true, wenn best eindeutig passt' },
  },
  required: ['best', 'others', 'sure'],
};

// Höchstens 15 Sekunden: Die Vorauswahl nach Namen ist schon gut, und bestätigt wird das Produkt ohnehin von Hand.
export async function pickSealed(photoBlob, seen, names, { timeoutMs = 15000 } = {}) {
  const imagePart = { inline_data: { mime_type: 'image/jpeg', data: await blobToBase64(photoBlob) } };
  const prompt = [
    'Auf dem Foto ist ein versiegeltes Sammelkarten-Produkt. Gelesen wurde bisher: ' + JSON.stringify({ name: seen.name, nameEn: seen.nameEn, setName: seen.setName, setCode: seen.setCode, type: seen.type, language: seen.language }) + '.',
    'Hier sind Produkte aus dem Cardmarket-Katalog (englische Namen). Welches davon ist genau das Produkt auf dem Foto?',
    'Achte auf: Erweiterung (deutsche Verpackungen haben deutsche Namen, z. B. Reisegefährten = Journey Together, Prismatische Entwicklungen = Prismatic Evolutions, Karmesin & Purpur = Scarlet & Violet), Art (einzelner Booster, Booster Box/Display mit 36 oder 18 Boostern, Elite/Top-Trainer-Box, Pokémon-Center-Ausgabe, Tin, Blister, Kollektion, Bundle), abgebildete Pokémon oder Figuren und Zusätze wie „Case“ (mehrere Kartons).',
    seen.game === 'pokemon' ? '' : 'Die Sprache entscheidet mit, der Preis ist sehr verschieden: „(Non-English)“, „(Asia Region Legal)“, „(Japanese)“ und „(OCG)“ sind japanische bzw. asiatische Ausgaben, „(Korean)“ koreanische. Eine Verpackung auf Deutsch, Englisch oder einer anderen europäischen Sprache ist der Eintrag ohne diesen Zusatz.',
    'Einträge mit „Case“ sind Versandkartons mit mehreren Boxen: nur wählen, wenn ein solcher Karton zu sehen ist. „Sleeved Booster“ ist ein Booster in einer Papphülle, „Deck Pack“ und „Bonus Pack“ sind kleine Beigaben, kein ganzes Deck.',
    'Stimmt die Erweiterung mit keinem Eintrag überein, setze best auf -1. Nimm nie eine andere Erweiterung, nur weil sie ähnlich aussieht.',
    '',
    ...names.map((n, k) => `${k}: ${n}`),
  ].join('\n');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const run = (model) => call({
    contents: [{ role: 'user', parts: [imagePart, { text: prompt }] }],
    generationConfig: { responseMimeType: 'application/json', responseJsonSchema: PICK_SCHEMA, temperature: 0 },
  }, controller.signal, model, undefined, STALL_MS.single);
  try {
    const { data } = await withFallback(run, controller.signal, { hedgeMs: 6000 });
    const r = parseJson(textOf(data)) || {};
    const ok = (i) => Number.isInteger(i) && i >= 0 && i < names.length;
    return {
      best: ok(r.best) ? r.best : -1,
      others: (Array.isArray(r.others) ? r.others : []).filter(ok).filter((i) => i !== r.best).slice(0, 3),
      sure: !!r.sure && ok(r.best),
    };
  } finally {
    clearTimeout(timer);
  }
}
