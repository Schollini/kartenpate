// Kleine Bausteine für die Oberfläche: Text sicher einsetzen, Meldungen, Blätter, Rückfragen.
import { icon } from './icons.js';

export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const money = new Map();
export function fmtMoney(value, currency = 'EUR') {
  if (!Number.isFinite(value)) return '–';
  if (!money.has(currency)) money.set(currency, new Intl.NumberFormat('de-DE', { style: 'currency', currency }));
  return money.get(currency).format(value);
}
export const fmtDate = (iso, opts = { day: 'numeric', month: 'numeric', year: 'numeric' }) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('de-DE', opts);
};
export const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

// ---------- Meldung unten

const toastEl = document.getElementById('toast');
let toastTimer = null;
export function toast(text, action = null, ms = 4000) {
  clearTimeout(toastTimer);
  toastEl.innerHTML = `<span>${esc(text)}</span>${action ? `<button type="button">${esc(action.label)}</button>` : ''}`;
  if (action) toastEl.querySelector('button').onclick = () => { hideToast(); action.run(); };
  toastEl.classList.add('show');
  toastTimer = setTimeout(hideToast, ms);
}
export function hideToast() { toastEl.classList.remove('show'); }

// ---------- Blatt von unten

const sheetEl = document.getElementById('sheet');
sheetEl.addEventListener('click', (e) => { if (e.target === sheetEl) closeSheet(); });
// Erst leeren, wenn nicht gleich danach schon das nächste Blatt geöffnet wurde
sheetEl.addEventListener('close', () => { if (!sheetEl.open) sheetEl.innerHTML = ''; });

// html: Inhalt des Formulars; mount(form) wird nach dem Öffnen aufgerufen
export function openSheet(html, mount) {
  sheetEl.innerHTML = `<form class="sheet-form" method="dialog" novalidate><div class="sheet-grip" aria-hidden="true"></div>${html}</form>`;
  if (!sheetEl.open) sheetEl.showModal();
  const form = sheetEl.querySelector('form');
  form.querySelector('.sheet-title')?.setAttribute('tabindex', '-1');
  form.querySelector('.sheet-title')?.focus();
  form.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) { e.preventDefault(); closeSheet(); } });
  mount?.(form);
  return form;
}
export function closeSheet() { if (sheetEl.open) sheetEl.close(); }

// ---------- Rückfrage

const confirmEl = document.getElementById('confirm');
export function confirmDialog(text, { ok = 'OK', cancel = 'Abbrechen', danger = false } = {}) {
  return new Promise((resolve) => {
    confirmEl.innerHTML = `<form class="confirm-form" method="dialog"><p>${esc(text)}</p><div class="confirm-actions">
      <button class="btn outline" value="no">${esc(cancel)}</button>
      <button class="btn ${danger ? 'danger' : 'primary'}" value="yes">${esc(ok)}</button></div></form>`;
    confirmEl.onclose = () => resolve(confirmEl.returnValue === 'yes');
    confirmEl.returnValue = '';
    confirmEl.showModal();
  });
}

// ---------- Bild groß ansehen

const viewerEl = document.getElementById('viewer');
viewerEl.addEventListener('click', () => viewerEl.close());
export function viewImage(src, alt = '') {
  viewerEl.innerHTML = `<img src="${esc(src)}" alt="${esc(alt)}"><button class="viewer-close" type="button" aria-label="Schließen">${icon.close}</button>`;
  viewerEl.showModal();
}
