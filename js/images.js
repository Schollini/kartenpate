// Fotos: für die Erkennung vorbereiten, und auf Wunsch als eigenes Kartenbild zuschneiden und gerade ziehen.

function loadImage(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => resolve({ img, url });
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Das Foto konnte nicht gelesen werden. Versuch es mit einem anderen Bild.'));
    };
    img.src = url;
  });
}

// Ganzes Foto (eine oder mehrere Karten) für die erste Erkennung
export const FULL_PHOTO_SIDE = 2560;

// Groß genug, damit die kleine Kartennummer lesbar bleibt. Fotos mit mehreren Karten (z. B. eine
// Mappenseite) brauchen mehr: Bei 1600 Pixeln ist jede Karte nur gut 400 Pixel breit und die Nummer
// oft nicht lesbar, dann muss die KI jede Karte ein zweites Mal ansehen (kostet Zeit und Tageslimit).
export async function prepareForAi(file, maxSide = 1600) {
  const { img, url } = await loadImage(file);
  try {
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Das Foto konnte nicht verarbeitet werden.'))), 'image/jpeg', 0.86);
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Profilbild: mittig quadratisch zuschneiden und klein als Bild-Text (data:-Adresse) zurückgeben
export async function squareDataUrl(file, size = 320) {
  const { img, url } = await loadImage(file);
  try {
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const sx = (img.naturalWidth - side) / 2;
    const sy = (img.naturalHeight - side) / 2;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
    return canvas.toDataURL('image/jpeg', 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}

// ---------- Eigenes Kartenbild (wenn die Datenbank kein Bild hat, z. B. bei japanischen Karten)

// box: [ymin, xmin, ymax, xmax] von 0 bis 1000, wie Gemini sie liefert
export function boxToCrop(box) {
  if (!Array.isArray(box) || box.length !== 4) return null;
  const [y0, x0, y1, x1] = box.map(Number);
  if (![y0, x0, y1, x1].every(Number.isFinite)) return null;
  // etwas Rand, damit keine Ecke abgeschnitten wird (die KI setzt den Umriss oft etwas zu eng)
  const padY = Math.max(8, (y1 - y0) * 0.035);
  const padX = Math.max(8, (x1 - x0) * 0.035);
  const top = Math.max(0, y0 - padY) / 1000;
  const left = Math.max(0, x0 - padX) / 1000;
  const bottom = Math.min(1000, y1 + padY) / 1000;
  const right = Math.min(1000, x1 + padX) / 1000;
  const w = right - left;
  const h = bottom - top;
  if (w <= 0.1 || h <= 0.1 || w * h < 0.04) return null;
  if (w > 0.98 && h > 0.98) return null; // füllt schon das ganze Bild
  return { x: left, y: top, w, h };
}

// ---------- Karte gerade ziehen

// Ecken (oben links, oben rechts, unten rechts, unten links; je [y, x] von 0 bis 1000) in Pixel umrechnen und prüfen
export function cornersToQuad(corners, width, height, minArea = 0.04, rotation = null) {
  if (!Array.isArray(corners) || corners.length !== 8) return null;
  const n = corners.map(Number);
  if (!n.every((v) => Number.isFinite(v) && v >= -30 && v <= 1030)) return null;
  let q = [0, 1, 2, 3].map((i) => ({ x: (n[i * 2 + 1] / 1000) * width, y: (n[i * 2] / 1000) * height }));
  if ([0, 90, 180, 270].includes(rotation)) q = orientQuad(q, rotation);
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  // Muss ein echtes Viereck ohne Überkreuzung sein
  const cross = (a, b, c) => (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
  const turns = [0, 1, 2, 3].map((i) => Math.sign(cross(q[i], q[(i + 1) % 4], q[(i + 2) % 4])));
  if (turns.some((t) => t === 0) || !turns.every((t) => t === turns[0])) return null;
  // Fläche: mindestens 4 % des Fotos (bei mehreren Karten auf einem Foto weniger)
  const area = Math.abs(q.reduce((s, p, i) => { const r = q[(i + 1) % 4]; return s + p.x * r.y - r.x * p.y; }, 0)) / 2;
  if (area < width * height * minArea) return null;
  // Seitenverhältnis wie eine Karte (63 × 88 mm, also etwa 1,4)
  let w = (dist(q[0], q[1]) + dist(q[3], q[2])) / 2;
  let h = (dist(q[0], q[3]) + dist(q[1], q[2])) / 2;
  if (w > h) {
    // Ecken waren quer angegeben: so drehen, dass die Karte hochkant herauskommt
    q = [q[3], q[0], q[1], q[2]];
    [w, h] = [h, w];
  }
  const ratio = h / w;
  if (ratio < 1.15 || ratio > 1.75) return null;
  // Ein kleines Stück nach außen, damit der Kartenrand sicher dabei ist
  const cx = q.reduce((s, p) => s + p.x, 0) / 4;
  const cy = q.reduce((s, p) => s + p.y, 0) / 4;
  return q.map((p) => ({ x: cx + (p.x - cx) * 1.012, y: cy + (p.y - cy) * 1.012 }));
}

// Ecken nach ihrer Lage im Foto ordnen (oben links, oben rechts, unten rechts, unten links)
// und dann so drehen, dass die Karte aufrecht herauskommt. Die KI sagt, wie die Karte liegt;
// so ist egal, in welcher Reihenfolge sie die Ecken angibt.
function orientQuad(q, rotation) {
  const cx = q.reduce((s, p) => s + p.x, 0) / 4;
  const cy = q.reduce((s, p) => s + p.y, 0) / 4;
  const sorted = [...q].sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));
  let start = 0;
  sorted.forEach((p, i) => { if (p.x + p.y < sorted[start].x + sorted[start].y) start = i; });
  const img = [0, 1, 2, 3].map((i) => sorted[(start + i) % 4]);
  const shift = rotation / 90; // 90: Kartenoberseite rechts, also ist oben rechts im Foto oben links auf der Karte
  return [0, 1, 2, 3].map((i) => img[(i + shift) % 4]);
}

export function rotateCanvas(src, rotation) {
  if (![90, 180, 270].includes(rotation)) return src;
  const c = document.createElement('canvas');
  const quarter = rotation !== 180;
  c.width = quarter ? src.height : src.width;
  c.height = quarter ? src.width : src.height;
  const ctx = c.getContext('2d');
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((-rotation * Math.PI) / 180); // zurückdrehen
  ctx.drawImage(src, -src.width / 2, -src.height / 2);
  return c;
}

// Abbildung vom Einheitsquadrat auf das Viereck (nach Heckbert)
function squareToQuad(q) {
  const [p0, p1, p2, p3] = q;
  const dx1 = p1.x - p2.x; const dx2 = p3.x - p2.x; const dx3 = p0.x - p1.x + p2.x - p3.x;
  const dy1 = p1.y - p2.y; const dy2 = p3.y - p2.y; const dy3 = p0.y - p1.y + p2.y - p3.y;
  let g = 0;
  let h = 0;
  if (Math.abs(dx3) > 1e-9 || Math.abs(dy3) > 1e-9) {
    const den = dx1 * dy2 - dx2 * dy1;
    g = (dx3 * dy2 - dx2 * dy3) / den;
    h = (dx1 * dy3 - dx3 * dy1) / den;
  }
  return {
    a: p1.x - p0.x + g * p1.x, b: p3.x - p0.x + h * p3.x, c: p0.x,
    d: p1.y - p0.y + g * p1.y, e: p3.y - p0.y + h * p3.y, f: p0.y, g, h,
  };
}

function cropQuadRegion(img, quad, maxSide = 2200) {
  const W = img.naturalWidth;
  const H = img.naturalHeight;
  const xs = quad.map((p) => p.x);
  const ys = quad.map((p) => p.y);
  const x0 = Math.max(0, Math.floor(Math.min(...xs)) - 4);
  const y0 = Math.max(0, Math.floor(Math.min(...ys)) - 4);
  const x1 = Math.min(W, Math.ceil(Math.max(...xs)) + 4);
  const y1 = Math.min(H, Math.ceil(Math.max(...ys)) + 4);
  const scale = Math.min(1, maxSide / Math.max(x1 - x0, y1 - y0));
  const region = document.createElement('canvas');
  region.width = Math.max(1, Math.round((x1 - x0) * scale));
  region.height = Math.max(1, Math.round((y1 - y0) * scale));
  region.getContext('2d', { willReadFrequently: true }).drawImage(img, x0, y0, x1 - x0, y1 - y0, 0, 0, region.width, region.height);
  const local = quad.map((p) => ({ x: (p.x - x0) * scale, y: (p.y - y0) * scale }));
  return { region, local };
}

function warp(img, quad, W, H) {
  const { region, local } = cropQuadRegion(img, quad);
  return warpFrom(region, local, W, H);
}

// ---------- Kartenrand genauer finden
// Die Ecken der KI liegen oft ein Stück innerhalb der Karte, dann fehlt am Rand ein Streifen.
// Darum: etwas größer ausschneiden und in einem schmalen Streifen um jede Kante nach der
// deutlichsten Kante (Karte gegen Hintergrund) suchen. Nach innen höchstens ein kleines Stück.

const mapUV = (m, u, v) => {
  const z = m.g * u + m.h * v + 1;
  return { x: (m.a * u + m.b * v + m.c) / z, y: (m.d * u + m.e * v + m.f) / z };
};

const GROW = 1.16; // 8 % je Seite größer suchen
const SAFE = 0.03; // ohne klare Kante: so viel Sicherheitsrand nach außen (Anteil der Kartenbreite/-höhe)

// Mögliche Kartenkanten zwischen a und b: deutliche Linien (höchstens 5, die stärksten), mit Stärke 0 bis 1.
// Leer, wenn es dort keine klare Kante gibt.
function edgeCandidates(profile, a, b) {
  const lo = Math.max(1, Math.min(a, b));
  const hi = Math.min(profile.length - 2, Math.max(a, b));
  let bestVal = 0;
  for (let i = lo; i <= hi; i += 1) bestVal = Math.max(bestVal, profile[i]);
  const sorted = [...profile].sort((x, y) => x - y);
  const median = sorted[Math.floor(sorted.length / 2)] || 0;
  if (bestVal < 10 || bestVal < median * 2.2) return [];
  const out = [];
  for (let i = lo; i <= hi; i += 1) {
    if (profile[i] >= bestVal * 0.2 && profile[i] >= profile[i - 1] && profile[i] >= profile[i + 1]) out.push({ i, s: profile[i] / bestVal });
  }
  return out.sort((x, y) => y.s - x.s).slice(0, 5);
}

const CARD_RATIO = 88 / 63;

export function refineQuad(img, quad) {
  try {
    const cx = quad.reduce((s, p) => s + p.x, 0) / 4;
    const cy = quad.reduce((s, p) => s + p.y, 0) / 4;
    const big = quad.map((p) => ({ x: cx + (p.x - cx) * GROW, y: cy + (p.y - cy) * GROW }));
    const { region, local } = cropQuadRegion(img, big, 700);
    const W = 240;
    const H = 336;
    const c = warpFrom(region, local, W, H);
    const d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data;
    const g = new Float32Array(W * H);
    for (let i = 0; i < W * H; i += 1) g[i] = d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11;
    // Spalten- und Zeilenprofil der Helligkeitssprünge (nur im mittleren Teil, Ecken sind rund)
    const col = new Float32Array(W);
    const row = new Float32Array(H);
    for (let x = 1; x < W - 1; x += 1) {
      let s = 0;
      for (let y = Math.round(H * 0.15); y < H * 0.85; y += 1) s += Math.abs(g[y * W + x + 1] - g[y * W + x - 1]);
      col[x] = s / (H * 0.7);
    }
    for (let y = 1; y < H - 1; y += 1) {
      let s = 0;
      for (let x = Math.round(W * 0.15); x < W * 0.85; x += 1) s += Math.abs(g[(y + 1) * W + x] - g[(y - 1) * W + x]);
      row[y] = s / (W * 0.7);
    }
    const ai = (1 - 1 / GROW) / 2; // wo die KI-Kante im vergrößerten Ausschnitt liegt
    const inner = ai + 0.12; // auch nach innen suchen: die KI setzt die Ecken manchmal zu weit außen
    const safe = Math.max(0, ai - SAFE / GROW); // Rückfall: großzügig nach außen
    const pad = 0.006; // die Kantenlinie selbst noch mitnehmen
    const side = (list, fallback, toUnit) => (list.length ? list.map((c) => ({ p: toUnit(c.i), s: c.s })) : [{ p: fallback, s: 0.5 }]);
    const Ls = side(edgeCandidates(col, 1, Math.round(inner * W)), safe, (i) => Math.max(0, i / W - pad));
    const Rs = side(edgeCandidates(col, W - 2, Math.round((1 - inner) * W)), 1 - safe, (i) => Math.min(1, (i + 1) / W + pad));
    const Ts = side(edgeCandidates(row, 1, Math.round(inner * H)), safe, (i) => Math.max(0, i / H - pad));
    const Bs = side(edgeCandidates(row, H - 2, Math.round((1 - inner) * H)), 1 - safe, (i) => Math.min(1, (i + 1) / H + pad));
    // Alle Kombinationen prüfen: die Karte muss das Seitenverhältnis einer Karte haben (63 × 88).
    // Von den passenden gewinnt die mit den deutlichsten Kanten, bei Gleichstand die größere
    // (lieber Rand als abgeschnitten). So fällt z. B. die Kante einer Mappenhülle heraus.
    const m = squareToQuad(big);
    const dist = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
    const full = dist(mapUV(m, 0, 0), mapUV(m, 1, 0)) * dist(mapUV(m, 0, 0), mapUV(m, 0, 1));
    let best = null;
    let closest = null;
    for (const l of Ls) for (const r of Rs) for (const t of Ts) for (const b of Bs) {
      const q = [mapUV(m, l.p, t.p), mapUV(m, r.p, t.p), mapUV(m, r.p, b.p), mapUV(m, l.p, b.p)];
      const w = (dist(q[0], q[1]) + dist(q[3], q[2])) / 2;
      const h = (dist(q[0], q[3]) + dist(q[1], q[2])) / 2;
      const err = Math.abs(h / w / CARD_RATIO - 1);
      const area = w * h;
      const score = l.s + r.s + t.s + b.s + (area / full) * 0.6 - err * 4;
      if (err < 0.045 && (!best || score > best.score)) best = { q, score, l, r, t, b, w };
      if (!closest || err < closest.err) closest = { q, err, area };
    }
    if (best) {
      // Heller Untergrund: Die Außenkante ist dann schwach, die Linie zwischen Kartenrand und
      // Bild innen stark. Liegt auf allen vier Seiten eine schwächere Linie ein Stück weiter
      // außen (so breit wie ein Kartenrand), ist das die echte Außenkante.
      const unitW = (W * best.w) / dist(mapUV(m, 0, 0.5), mapUV(m, 1, 0.5)); // Pixel im Raster je Kartenbreite
      const outerOf = (list, cur, dir, n) => {
        const hits = list.filter((c) => {
          const off = (dir * (cur.p - c.p) * n) / unitW; // Abstand nach außen, als Anteil der Kartenbreite
          return off > 0.025 && off < 0.075;
        });
        return hits.length ? hits.reduce((x, y) => (dir * (cur.p - x.p) > dir * (cur.p - y.p) ? x : y)) : null;
      };
      const o = [outerOf(Ls, best.l, 1, W), outerOf(Rs, best.r, -1, W), outerOf(Ts, best.t, 1, H), outerOf(Bs, best.b, -1, H)];
      if (o.every(Boolean)) {
        return [mapUV(m, o[0].p, o[2].p), mapUV(m, o[1].p, o[2].p), mapUV(m, o[1].p, o[3].p), mapUV(m, o[0].p, o[3].p)];
      }
      return best.q;
    }
    const aiQ = [mapUV(m, ai, ai), mapUV(m, 1 - ai, ai), mapUV(m, 1 - ai, 1 - ai), mapUV(m, ai, 1 - ai)];
    const aiArea = dist(aiQ[0], aiQ[1]) * dist(aiQ[0], aiQ[3]);
    if (closest && closest.err < 0.1 && closest.area >= aiArea * 0.98) return closest.q;
    // Nichts passt: überall den Sicherheitsrand nehmen
    return [mapUV(m, safe, safe), mapUV(m, 1 - safe, safe), mapUV(m, 1 - safe, 1 - safe), mapUV(m, safe, 1 - safe)];
  } catch {
    const cx = quad.reduce((t, p) => t + p.x, 0) / 4;
    const cy = quad.reduce((t, p) => t + p.y, 0) / 4;
    return quad.map((p) => ({ x: cx + (p.x - cx) * (1 + 2 * SAFE), y: cy + (p.y - cy) * (1 + 2 * SAFE) }));
  }
}

function warpFrom(src, quad, W, H) {
  const sctx = src.getContext('2d', { willReadFrequently: true });
  const sw = src.width;
  const sh = src.height;
  const s = sctx.getImageData(0, 0, sw, sh).data;
  const out = document.createElement('canvas');
  out.width = W;
  out.height = H;
  const octx = out.getContext('2d');
  const od = octx.createImageData(W, H);
  const o = od.data;
  const m = squareToQuad(quad);
  for (let y = 0; y < H; y += 1) {
    const v = (y + 0.5) / H;
    for (let x = 0; x < W; x += 1) {
      const u = (x + 0.5) / W;
      const z = m.g * u + m.h * v + 1;
      let fx = (m.a * u + m.b * v + m.c) / z - 0.5;
      let fy = (m.d * u + m.e * v + m.f) / z - 0.5;
      fx = Math.min(sw - 1.001, Math.max(0, fx));
      fy = Math.min(sh - 1.001, Math.max(0, fy));
      const x0 = fx | 0;
      const y0 = fy | 0;
      const ax = fx - x0;
      const ay = fy - y0;
      const i00 = (y0 * sw + x0) * 4;
      const i10 = i00 + 4;
      const i01 = i00 + sw * 4;
      const i11 = i01 + 4;
      const k = (y * W + x) * 4;
      for (let ch = 0; ch < 3; ch += 1) {
        const top = s[i00 + ch] + (s[i10 + ch] - s[i00 + ch]) * ax;
        const bot = s[i01 + ch] + (s[i11 + ch] - s[i01 + ch]) * ax;
        o[k + ch] = top + (bot - top) * ay;
      }
      o[k + 3] = 255;
    }
  }
  octx.putImageData(od, 0, 0);
  return out;
}

function scaled(canvas, w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(canvas, 0, 0, w, h);
  return c;
}

function drawCrop(img, maxSide, crop) {
  const sx = crop ? crop.x * img.naturalWidth : 0;
  const sy = crop ? crop.y * img.naturalHeight : 0;
  const sw = crop ? crop.w * img.naturalWidth : img.naturalWidth;
  const sh = crop ? crop.h * img.naturalHeight : img.naturalHeight;
  const scale = Math.min(1, maxSide / Math.max(sw, sh));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(sw * scale));
  c.height = Math.max(1, Math.round(sh * scale));
  c.getContext('2d').drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
  return c;
}

// Ausschnitt auf Kartenform (63 × 88) erweitern, damit die Anzeige nichts mehr abschneidet
function toCardShape(crop, iw, ih, landscape = false) {
  if (!crop) return null;
  const want = landscape ? 63 / 88 : 88 / 63;
  let w = crop.w * iw;
  let h = crop.h * ih;
  const cx = (crop.x + crop.w / 2) * iw;
  const cy = (crop.y + crop.h / 2) * ih;
  if (h / w > want) w = h / want; else h = w * want;
  w = Math.min(w, iw);
  h = Math.min(h, ih);
  const x = Math.min(Math.max(0, cx - w / 2), iw - w);
  const y = Math.min(Math.max(0, cy - h / 2), ih - h);
  return { x: x / iw, y: y / ih, w: w / iw, h: h / ih };
}

// Liefert Bild-Text (data:-Adressen), keine Dateien: die gehen in Safari nicht verloren.
// ai: Ergebnis der Erkennung mit den Ecken (corners) und dem Umriss (box)
export async function cardPhotoData(blob, ai) {
  const { img, url } = await loadImage(blob);
  try {
    let quad = cornersToQuad(ai?.corners, img.naturalWidth, img.naturalHeight, 0.04, ai?.rotation ?? null);
    if (quad) quad = refineQuad(img, quad);
    let full;
    let straightened = false;
    if (quad) {
      full = warp(img, quad, 700, 978);
      straightened = true;
    } else {
      const rot = ai?.rotation;
      const quarter = rot === 90 || rot === 270;
      // Querliegende Karte: Ausschnitt in Querform, danach aufrecht drehen
      const crop = boxToCrop(ai?.box);
      full = rotateCanvas(drawCrop(img, 1000, toCardShape(crop, img.naturalWidth, img.naturalHeight, quarter)), rot);
    }
    const tw = 258;
    const th = Math.round((full.height / full.width) * tw);
    return { full: full.toDataURL('image/jpeg', 0.84), thumb: scaled(full, tw, th).toDataURL('image/jpeg', 0.8), straightened };
  } finally {
    URL.revokeObjectURL(url);
  }
}

// ---------- Mehrere Karten auf einem Foto

const toBlob = (canvas, q = 0.9) => new Promise((resolve, reject) => {
  canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Das Foto konnte nicht verarbeitet werden.'))), 'image/jpeg', q);
});

// Umriss mit etwas Rand, ohne Mindestgröße (kleine Karten auf einem großen Foto)
function looseBox(box) {
  if (!Array.isArray(box) || box.length !== 4) return null;
  const [y0, x0, y1, x1] = box.map(Number);
  if (![y0, x0, y1, x1].every(Number.isFinite)) return null;
  const padY = (y1 - y0) * 0.04;
  const padX = (x1 - x0) * 0.04;
  const top = Math.max(0, y0 - padY) / 1000;
  const left = Math.max(0, x0 - padX) / 1000;
  const bottom = Math.min(1000, y1 + padY) / 1000;
  const right = Math.min(1000, x1 + padX) / 1000;
  if (right - left < 0.03 || bottom - top < 0.03) return null;
  return { x: left, y: top, w: right - left, h: bottom - top };
}

// Eine Karte aus dem Originalfoto herauslösen: gerade gezogen, wenn die Ecken stimmen,
// sonst als Rechteck. Hoch genug aufgelöst, dass die kleine Nummer unten lesbar ist.
function cutOne(img, ai, minArea) {
  const W = img.naturalWidth;
  const H = img.naturalHeight;
  let quad = cornersToQuad(ai?.corners, W, H, minArea, ai?.rotation ?? null);
  if (quad) quad = refineQuad(img, quad);
  if (quad) {
    // Nur den Bereich um die Karte lesen, nicht das ganze Foto (spart Speicher auf dem iPhone)
    const { region, local } = cropQuadRegion(img, quad);
    const side = Math.hypot(local[0].x - local[3].x, local[0].y - local[3].y);
    const outH = Math.round(Math.max(700, Math.min(1260, side)));
    return warpFrom(region, local, Math.round(outH * 63 / 88), outH);
  }
  const crop = looseBox(ai?.box);
  return crop ? drawCrop(img, 1600, crop) : null;
}

// Für jede erkannte Karte ein eigenes Bild (Blob) oder null, wenn der Umriss nicht passt
export async function cutCards(file, list) {
  const { img, url } = await loadImage(file);
  try {
    const out = [];
    for (const ai of list) {
      const canvas = cutOne(img, ai, 0.004);
      out.push(canvas ? await toBlob(canvas) : null);
    }
    return out;
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Zweiter Blick auf eine einzelne Karte: nur die Karte, vergrößert. null, wenn der Umriss nicht passt
// (dann brächte ein zweiter Blick nichts Neues).
export async function cutForReread(file, ai) {
  const { img, url } = await loadImage(file);
  try {
    const canvas = cutOne(img, ai, 0.02);
    return canvas ? await toBlob(canvas) : null;
  } finally {
    URL.revokeObjectURL(url);
  }
}
