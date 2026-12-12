// Fotos verkleinern und auf die Karte zuschneiden, damit der Speicher reicht.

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

// crop: { x, y, w, h } als Anteile von 0 bis 1
function draw(img, maxSide, quality, crop = null) {
  const sx = crop ? crop.x * img.naturalWidth : 0;
  const sy = crop ? crop.y * img.naturalHeight : 0;
  const sw = crop ? crop.w * img.naturalWidth : img.naturalWidth;
  const sh = crop ? crop.h * img.naturalHeight : img.naturalHeight;
  const scale = Math.min(1, maxSide / Math.max(sw, sh));
  const w = Math.max(1, Math.round(sw * scale));
  const h = Math.max(1, Math.round(sh * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d').drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Das Foto konnte nicht gespeichert werden.'))), 'image/jpeg', quality);
  });
}

// Foto für die KI: groß genug, damit die kleine Kartennummer lesbar bleibt
export async function prepareForAi(file) {
  const { img, url } = await loadImage(file);
  try {
    return await draw(img, 1600, 0.86);
  } finally {
    URL.revokeObjectURL(url);
  }
}

// box: [ymin, xmin, ymax, xmax] von 0 bis 1000, wie Gemini sie liefert
export function boxToCrop(box) {
  if (!Array.isArray(box) || box.length !== 4) return null;
  const [y0, x0, y1, x1] = box.map(Number);
  if (![y0, x0, y1, x1].every(Number.isFinite)) return null;
  const pad = 12; // etwas Rand, damit keine Ecke abgeschnitten wird
  const top = Math.max(0, y0 - pad) / 1000;
  const left = Math.max(0, x0 - pad) / 1000;
  const bottom = Math.min(1000, y1 + pad) / 1000;
  const right = Math.min(1000, x1 + pad) / 1000;
  const w = right - left;
  const h = bottom - top;
  if (w <= 0.1 || h <= 0.1 || w * h < 0.08) return null;
  if (w > 0.97 && h > 0.97) return null; // füllt schon das ganze Bild
  return { x: left, y: top, w, h };
}

// Gespeicherte Fassung: zugeschnitten (wenn möglich) plus Vorschaubild
export async function processPhoto(blob, crop = null) {
  const { img, url } = await loadImage(blob);
  try {
    const full = await draw(img, 1200, 0.84, crop);
    const thumb = await draw(img, 360, 0.8, crop);
    return { full, thumb };
  } finally {
    URL.revokeObjectURL(url);
  }
}
