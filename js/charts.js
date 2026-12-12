// Kleine Linien-Diagramme für den Preisverlauf, ohne Bibliothek.
// Eine Linie, dünne Achsen, Punkte zum Antippen mit Hinweis (Datum und Preis).
import { esc, fmtMoney } from './ui.js';

const W = 320;
const H = 150;
const TOP = 16;
const BOTTOM = 26; // Platz für die Beschriftung unten
const LEFT = 52; // Platz für die Preisbeschriftung links
const RIGHT = 6;

// points: [{ v, label, short?, x? }]  x von 0 bis 1 (sonst gleichmäßig verteilt)
// opts: { currency, aria, axis: 'ends' | 'all' }
export function lineChart(points, { currency = 'EUR', aria = 'Preisverlauf', axis = 'ends' } = {}) {
  const pts = points.filter((p) => Number.isFinite(p.v));
  if (pts.length < 2) return '';
  const vals = pts.map((p) => p.v);
  let min = Math.min(...vals);
  let max = Math.max(...vals);
  const pad = (max - min) * 0.15 || Math.max(max * 0.1, 0.05);
  min = Math.max(0, min - pad);
  max += pad;
  const plotH = H - TOP - BOTTOM;
  const sx = (p, i) => LEFT + (Number.isFinite(p.x) ? p.x : i / (pts.length - 1)) * (W - LEFT - RIGHT);
  const sy = (v) => TOP + (1 - (v - min) / (max - min)) * plotH;
  const xy = pts.map((p, i) => ({ ...p, x: sx(p, i), y: sy(p.v) }));
  const grid = [max, (max + min) / 2, min].map((g) => {
    const y = sy(g).toFixed(1);
    return `<line x1="${LEFT}" x2="${W - RIGHT}" y1="${y}" y2="${y}" class="ch-grid"/>
      <text x="${LEFT - 6}" y="${(sy(g) + 3.5).toFixed(1)}" text-anchor="end" class="ch-ylab">${esc(fmtMoney(g, currency))}</text>`;
  }).join('');
  const line = xy.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const xlabs = (axis === 'all' ? xy : [xy[0], xy[xy.length - 1]]).map((p, i, arr) => {
    const anchor = axis === 'all' ? 'middle' : i === 0 ? 'start' : 'end';
    const x = axis === 'all' ? Math.min(W - RIGHT - 18, Math.max(LEFT + 4, p.x)) : arr.length === 1 ? p.x : i === 0 ? LEFT : W - RIGHT;
    return `<text x="${x.toFixed(1)}" y="${H - 6}" text-anchor="${anchor}" class="ch-xlab">${esc(p.short || p.label)}</text>`;
  }).join('');
  const last = xy[xy.length - 1];
  const data = xy.map((p) => ({ x: +(p.x / W).toFixed(4), y: +(p.y / H).toFixed(4), t: `${p.label} · ${fmtMoney(p.v, currency)}` }));
  return `<div class="chart" data-points='${esc(JSON.stringify(data))}'>
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(aria)}">
      ${grid}
      <polyline points="${line}" class="ch-line"/>
      ${xy.map((p) => `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4" class="ch-dot"/>`).join('')}
      <text x="${Math.min(last.x, W - RIGHT).toFixed(1)}" y="${Math.max(TOP - 4, last.y - 10).toFixed(1)}" text-anchor="end" class="ch-last">${esc(fmtMoney(last.v, currency))}</text>
      <line class="ch-cross" x1="0" x2="0" y1="${TOP}" y2="${H - BOTTOM}" visibility="hidden"/>
      <circle class="ch-focus" r="6" cx="0" cy="0" visibility="hidden"/>
      ${xlabs}
    </svg>
    <div class="ch-tip" hidden></div>
    <div class="visually-hidden"><table><caption>${esc(aria)}</caption><tbody>${pts.map((p) => `<tr><th scope="row">${esc(p.label)}</th><td>${esc(fmtMoney(p.v, currency))}</td></tr>`).join('')}</tbody></table></div>
  </div>`;
}

// Hinweis beim Fahren oder Tippen über das Diagramm
function show(chart, clientX) {
  const svg = chart.querySelector('svg');
  const tip = chart.querySelector('.ch-tip');
  let data;
  try { data = JSON.parse(chart.dataset.points); } catch { return; }
  const box = svg.getBoundingClientRect();
  const rel = (clientX - box.left) / box.width;
  const p = data.reduce((best, d) => (Math.abs(d.x - rel) < Math.abs(best.x - rel) ? d : best), data[0]);
  const cross = svg.querySelector('.ch-cross');
  const focus = svg.querySelector('.ch-focus');
  cross.setAttribute('x1', p.x * W);
  cross.setAttribute('x2', p.x * W);
  cross.setAttribute('visibility', 'visible');
  focus.setAttribute('cx', p.x * W);
  focus.setAttribute('cy', p.y * H);
  focus.setAttribute('visibility', 'visible');
  tip.textContent = p.t;
  tip.hidden = false;
  const left = Math.min(Math.max(p.x * box.width, 70), box.width - 70);
  tip.style.left = `${left}px`;
  tip.style.top = `${Math.max(0, p.y * box.height - 44)}px`;
}
function hide(chart) {
  chart.querySelector('.ch-tip').hidden = true;
  chart.querySelectorAll('.ch-cross, .ch-focus').forEach((el) => el.setAttribute('visibility', 'hidden'));
}

let bound = false;
export function bindCharts() {
  if (bound) return;
  bound = true;
  document.addEventListener('pointermove', (e) => {
    const chart = e.target.closest?.('.chart');
    if (chart) show(chart, e.clientX);
  });
  document.addEventListener('pointerdown', (e) => {
    const chart = e.target.closest?.('.chart');
    document.querySelectorAll('.chart').forEach((c) => { if (c !== chart) hide(c); });
    if (chart) show(chart, e.clientX);
  });
  document.addEventListener('pointerout', (e) => {
    const chart = e.target.closest?.('.chart');
    if (chart && e.pointerType === 'mouse' && !chart.contains(e.relatedTarget)) hide(chart);
  });
}
