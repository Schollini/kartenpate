// Verschlüsselung fürs Teilen in Cultor TCG. Alles passiert auf dem Gerät, bevor etwas hochgeht.
// - Jeder hat einen Inhaltsschlüssel (AES-GCM, 256 Bit) und ein ECDH-P-256-Schlüsselpaar.
// - Für jeden Freund entsteht ein eigener, nur für ihn lesbarer Stand (ECDH). Der Server sieht nur Zeichensalat.
// - Einladungscodes leiten per PBKDF2 einen Schlüssel ab; auf dem Server liegt nur der gehashte Code.
const te = new TextEncoder();
const td = new TextDecoder();
const subtle = () => crypto.subtle;

// ---------- Base64 für Adressen

export function b64(bytes) {
  let s = '';
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function unb64(str) {
  const s = String(str || '').replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(s + '='.repeat((4 - (s.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

export function randomBytes(n) {
  const b = new Uint8Array(n);
  crypto.getRandomValues(b);
  return b;
}

export async function sha256(text) {
  return new Uint8Array(await subtle().digest('SHA-256', te.encode(text)));
}
export async function sha256hex(text, len = 64) {
  return [...await sha256(text)].map((x) => x.toString(16).padStart(2, '0')).join('').slice(0, len);
}

// ---------- Komprimieren (gzip, wo der Browser es kann)

async function pipe(bytes, stream) {
  const res = new Response(new Blob([bytes]).stream().pipeThrough(stream));
  return new Uint8Array(await res.arrayBuffer());
}
async function pack(bytes) {
  if (typeof CompressionStream === 'function') {
    try { return concat(Uint8Array.of(1), await pipe(bytes, new CompressionStream('gzip'))); } catch { /* unten ohne */ }
  }
  return concat(Uint8Array.of(0), bytes);
}
async function unpack(bytes) {
  if (bytes[0] === 1) return pipe(bytes.subarray(1), new DecompressionStream('gzip'));
  return bytes.subarray(1);
}
function concat(a, b) {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

// ---------- Inhaltsschlüssel

const keyCache = new Map();
async function aesKey(raw) {
  const k = typeof raw === 'string' ? raw : b64(raw);
  if (keyCache.has(k)) return keyCache.get(k);
  const key = await subtle().importKey('raw', unb64(k), 'AES-GCM', false, ['encrypt', 'decrypt']);
  keyCache.set(k, key);
  return key;
}

export const newContentKey = () => b64(randomBytes(32));

// Verschlüsselt: 12 Byte Zufall + Geheimtext. key: Base64-Text oder CryptoKey
export async function seal(key, bytes) {
  const k = key instanceof CryptoKey ? key : await aesKey(key);
  const iv = randomBytes(12);
  const ct = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv }, k, bytes));
  return concat(iv, ct);
}
export async function open(key, sealed) {
  const k = key instanceof CryptoKey ? key : await aesKey(key);
  const u = sealed instanceof Uint8Array ? sealed : new Uint8Array(sealed);
  return new Uint8Array(await subtle().decrypt({ name: 'AES-GCM', iv: u.subarray(0, 12) }, k, u.subarray(12)));
}
export async function sealJson(key, obj) {
  return seal(key, await pack(te.encode(JSON.stringify(obj))));
}
export async function openJson(key, sealed) {
  return JSON.parse(td.decode(await unpack(await open(key, sealed))));
}

// ---------- Schlüsselpaar zum Annehmen von Einladungen

export async function newKeyPair() {
  const pair = await subtle().generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveKey']);
  const pub = new Uint8Array(await subtle().exportKey('raw', pair.publicKey));
  const priv = await subtle().exportKey('jwk', pair.privateKey);
  return { pub: b64(pub), priv };
}

const sharedCache = new Map();
async function sharedKey(privJwk, pubB64) {
  const id = `${privJwk.d}|${pubB64}`;
  if (sharedCache.has(id)) return sharedCache.get(id);
  const priv = await subtle().importKey('jwk', privJwk, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveKey']);
  const pub = await subtle().importKey('raw', unb64(pubB64), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const key = await subtle().deriveKey({ name: 'ECDH', public: pub }, priv, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  sharedCache.set(id, key);
  return key;
}
// Nur Absender und Empfänger können das lesen
export async function sealFor(privJwk, theirPub, obj) {
  return sealJson(await sharedKey(privJwk, theirPub), obj);
}
export async function openFrom(privJwk, theirPub, sealed) {
  return openJson(await sharedKey(privJwk, theirPub), sealed);
}

// ---------- Einladungscodes (eigene Salze für Cultor TCG)

// 8 Zeichen ohne leicht verwechselbare (I, O, 0, 1)
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function newInviteCode() {
  return [...randomBytes(8)].map((b) => ALPHABET[b % 32]).join('');
}
export function cleanCode(text) {
  const s = String(text || '');
  const m = s.match(/[?&#]c=([A-Za-z0-9-]+)/);
  const raw = (m ? m[1] : s).toUpperCase().replace(/[^A-Z0-9]/g, '');
  return raw.length === 8 && [...raw].every((c) => ALPHABET.includes(c)) ? raw : '';
}
export const prettyCode = (code) => `${code.slice(0, 4)} ${code.slice(4)}`;

// Kennung der Einladung auf dem Server (aus ihr lässt sich der Code nicht ablesen)
export const inviteId = (code) => sha256hex(`kartenpate-einladung:${code}`, 40);

export async function codeKey(code) {
  const base = await subtle().importKey('raw', te.encode(code), 'PBKDF2', false, ['deriveKey']);
  return subtle().deriveKey(
    { name: 'PBKDF2', salt: te.encode('kartenpate-einladung-v1'), iterations: 150000, hash: 'SHA-256' },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  );
}

// Beweis, dass jemand eine Einladung hatte: Prüfwert aus dem Inhaltsschlüssel des Einladenden
export const inviteProof = (contentKey) => sha256hex(`kartenpate-beweis:${contentKey}`, 32);
