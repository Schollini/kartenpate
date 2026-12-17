// Sammler-Abzeichen (36 Stufen-Badges: 6 Disziplinen × 6 Prestige-Ränge)

export const BADGES_KEY = 'karten.badgesSeen';
export const MAX_EQUIPPED = 3;

function escHtml(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export const TIERS = [
  { tier: 1, key: 'bronze', roman: 'I', label: 'Bronze', color: '#B46B3D' },
  { tier: 2, key: 'silver', roman: 'II', label: 'Silber', color: '#7D899B' },
  { tier: 3, key: 'gold', roman: 'III', label: 'Gold', color: '#D49B2A' },
  { tier: 4, key: 'platinum', roman: 'IV', label: 'Platin', color: '#4B8FA6' },
  { tier: 5, key: 'sapphire', roman: 'V', label: 'Saphir', color: '#2C5DB8' },
  { tier: 6, key: 'diamond', roman: 'VI', label: 'Diamant', color: '#7A4EE8' },
];

export const CATEGORIES = [
  { id: 'cards', name: 'Sammlung · Karten-Anzahl', short: 'Karten' },
  { id: 'value', name: 'Depot-Wert', short: 'Wert' },
  { id: 'sets', name: 'Sets & Vollständigkeit', short: 'Sets' },
  { id: 'trades', name: 'Fairer Tausch', short: 'Tausch' },
  { id: 'sealed', name: 'Sealed-Tresor', short: 'Sealed' },
  { id: 'hold', name: 'Haltefrist & Ausdauer', short: 'Ausdauer' },
];

const TIER_MAP = new Map(TIERS.map((t) => [t.tier, t]));

function makeBadge(id, category, tier, name, img, goal, unit, desc) {
  const t = TIER_MAP.get(tier);
  return {
    id,
    category,
    tier,
    tierKey: t.key,
    tierRoman: t.roman,
    tierLabel: t.label,
    tierColor: t.color,
    name,
    img,
    goal,
    unit,
    desc,
  };
}

export const BADGES = [
  // 1. Sammlung · Karten-Anzahl
  makeBadge('cards-1', 'cards', 1, 'Erster Funken', 'img/badges/first-scan.jpg', 1, 'Karte', 'Deine erste Karte gescannt oder hinzugefügt.'),
  makeBadge('cards-25', 'cards', 2, 'Sammler-Start', 'img/badges/100-cards.jpg', 25, 'Karten', 'Mindestens 25 Karten in deiner Sammlung.'),
  makeBadge('cards-100', 'cards', 3, '100er-Club', 'img/badges/100-cards.jpg', 100, 'Karten', 'Mindestens 100 Karten in deiner Sammlung.'),
  makeBadge('cards-500', 'cards', 4, 'Groß-Archiv', 'img/badges/100-cards.jpg', 500, 'Karten', 'Mindestens 500 Karten in deiner Sammlung.'),
  makeBadge('cards-1000', 'cards', 5, 'Tausender-Tresor', 'img/badges/100-cards.jpg', 1000, 'Karten', 'Die magische Grenze von 1.000 Karten erreicht.'),
  makeBadge('cards-10000', 'cards', 6, 'Legenden-Bibliothek', 'img/badges/100-cards.jpg', 10000, 'Karten', 'Unglaubliche 10.000 Karten in deiner Sammlung.'),

  // 2. Depot-Wert (€)
  makeBadge('value-50', 'value', 1, 'Erster Schatz', 'img/badges/first-scan.jpg', 50, '€', 'Sammlungswert ab 50 € erreicht.'),
  makeBadge('value-250', 'value', 2, 'Solides Depot', 'img/badges/first-scan.jpg', 250, '€', 'Sammlungswert ab 250 € erreicht.'),
  makeBadge('value-1000', 'value', 3, 'Tausender-Marke', 'img/badges/100-cards.jpg', 1000, '€', 'Sammlungswert ab 1.000 € erreicht.'),
  makeBadge('value-5000', 'value', 4, 'Sammler-Portfolio', 'img/badges/100-cards.jpg', 5000, '€', 'Sammlungswert ab 5.000 € erreicht.'),
  makeBadge('value-15000', 'value', 5, 'Hochkaräter', 'img/badges/100-cards.jpg', 15000, '€', 'Sammlungswert ab 15.000 € erreicht.'),
  makeBadge('value-50000', 'value', 6, 'Schatzkammer', 'img/badges/100-cards.jpg', 50000, '€', 'Sammlungswert ab 50.000 € erreicht.'),

  // 3. Sets & Vollständigkeit
  makeBadge('sets-3', 'sets', 1, 'Set-Entdecker', 'img/badges/set-master.jpg', 3, 'Sets', 'Karten aus mindestens 3 verschiedenen Sets.'),
  makeBadge('sets-10', 'sets', 2, 'Weltenbummler', 'img/badges/set-master.jpg', 10, 'Sets', 'Karten aus mindestens 10 verschiedenen Sets.'),
  makeBadge('sets-50pct', 'sets', 3, 'Halber Weg', 'img/badges/set-master.jpg', 50, '%', 'Ein Kartenset mindestens zur Hälfte (50 %) gefüllt.'),
  makeBadge('sets-75pct', 'sets', 4, 'Kurz vorm Ziel', 'img/badges/set-master.jpg', 75, '%', 'Ein Kartenset zu mindestens 75 % vervollständigt.'),
  makeBadge('sets-1full', 'sets', 5, 'Set-Meister', 'img/badges/set-master.jpg', 1, 'Set 100 %', 'Dein erstes komplettes Kartenset (100 %) erreicht.'),
  makeBadge('sets-5full', 'sets', 6, 'Großmeister', 'img/badges/set-master.jpg', 5, 'Sets 100 %', 'Fünf komplette Kartensets (100 %) in deiner Sammlung.'),

  // 4. Fairer Tausch
  makeBadge('trades-1', 'trades', 1, 'Erster Handschlag', 'img/badges/fair-trade.jpg', 1, 'Tausch', 'Deinen ersten Tausch im Tausch-Rechner umgebucht.'),
  makeBadge('trades-5', 'trades', 2, 'Stamm-Tauscher', 'img/badges/fair-trade.jpg', 5, 'Tausche', 'Fünf Tausche sauber abgeschlossen.'),
  makeBadge('trades-15', 'trades', 3, 'Tisch-Profi', 'img/badges/fair-trade.jpg', 15, 'Tausche', 'Fünfzehn Tausche im Tausch-Rechner verbucht.'),
  makeBadge('trades-50', 'trades', 4, 'Tausch-Händler', 'img/badges/fair-trade.jpg', 50, 'Tausche', 'Fünfzig Tausche abgeschlossen.'),
  makeBadge('trades-100', 'trades', 5, 'Börsen-Ass', 'img/badges/fair-trade.jpg', 100, 'Tausche', 'Einhundert Tausche sauber dokumentiert.'),
  makeBadge('trades-250', 'trades', 6, 'Tausch-Legende', 'img/badges/fair-trade.jpg', 250, 'Tausche', 'Unglaubliche 250 Tausche abgeschlossen.'),

  // 5. Sealed-Tresor
  makeBadge('sealed-1', 'sealed', 1, 'Erstes Siegel', 'img/badges/sealed-vault.jpg', 1, 'Produkt', 'Dein erstes versiegeltes Produkt hinzugefügt.'),
  makeBadge('sealed-5', 'sealed', 2, 'Kleines Lager', 'img/badges/sealed-vault.jpg', 5, 'Produkte', 'Fünf versiegelte Produkte in der Sammlung.'),
  makeBadge('sealed-15', 'sealed', 3, 'Boxen-Sammler', 'img/badges/sealed-vault.jpg', 15, 'Produkte', 'Fünfzehn versiegelte Produkte im Bestand.'),
  makeBadge('sealed-50', 'sealed', 4, 'Display-Tresor', 'img/badges/sealed-vault.jpg', 50, 'Produkte', 'Fünfzig versiegelte Produkte gesammelt.'),
  makeBadge('sealed-150', 'sealed', 5, 'Archiv-Bunker', 'img/badges/sealed-vault.jpg', 150, 'Produkte', '150 versiegelte Produkte in deinem Tresor.'),
  makeBadge('sealed-500', 'sealed', 6, 'Unantastbar', 'img/badges/sealed-vault.jpg', 500, 'Produkte', '500 versiegelte Produkte in deiner Sammlung.'),

  // 6. Haltefrist & Ausdauer
  makeBadge('hold-30d', 'hold', 1, 'Geduldiger Start', 'img/badges/diamond-hands.jpg', 30, 'Tage', 'Mindestens 30 Tage Haltedauer ab Kaufdatum.'),
  makeBadge('hold-180d', 'hold', 2, 'Halbjahres-Hüter', 'img/badges/diamond-hands.jpg', 180, 'Tage', 'Mindestens ein halbes Jahr (180 Tage) gehalten.'),
  makeBadge('hold-1y1', 'hold', 3, 'Jahreshüter', 'img/badges/diamond-hands.jpg', 1, 'Jahr', 'Erste Karte oder Box über 1 Jahr (365 Tage) gehalten.'),
  makeBadge('hold-1y10', 'hold', 4, 'Eiserne Hand', 'img/badges/diamond-hands.jpg', 10, 'Stück ≥ 1 J.', '10 Exemplare über 1 Jahr gehalten.'),
  makeBadge('hold-1y50', 'hold', 5, 'Langfrist-Archiv', 'img/badges/diamond-hands.jpg', 50, 'Stück ≥ 1 J.', '50 Exemplare über 1 Jahr gehalten.'),
  makeBadge('hold-1y250', 'hold', 6, 'Diamanthände', 'img/badges/diamond-hands.jpg', 250, 'Stück ≥ 1 J.', '250 Exemplare über 1 Jahr gehalten.'),
];

export const BADGE_BY_ID = new Map(BADGES.map((b) => [b.id, b]));

/**
 * Validiert ausgerüstete Badge-IDs (max. 3, keine Duplikate; optional nur freigeschaltete).
 */
export function normalizeEquipped(rawIds, evaluated = null) {
  if (!Array.isArray(rawIds)) return [];
  const unlockedSet = Array.isArray(evaluated)
    ? new Set(evaluated.filter((b) => b.unlocked).map((b) => b.id))
    : null;
  const out = [];
  for (const id of rawIds) {
    if (typeof id !== 'string' || !BADGE_BY_ID.has(id) || out.includes(id)) continue;
    if (unlockedSet && !unlockedSet.has(id)) continue;
    out.push(id);
    if (out.length >= MAX_EQUIPPED) break;
  }
  return out;
}

/**
 * Rüstet ein freigeschaltetes Abzeichen aus oder legt es ab (max. 3 Plätze).
 */
export function toggleEquipBadge(currentIds, badgeId, evaluated = null, { replaceOldest = false } = {}) {
  const cur = normalizeEquipped(currentIds, evaluated);
  if (!BADGE_BY_ID.has(badgeId)) return { ids: cur, status: 'locked' };
  if (Array.isArray(evaluated)) {
    const item = evaluated.find((b) => b.id === badgeId);
    if (!item?.unlocked) return { ids: cur, status: 'locked' };
  }
  const idx = cur.indexOf(badgeId);
  if (idx >= 0) {
    return { ids: cur.filter((x) => x !== badgeId), status: 'unequipped' };
  }
  if (cur.length < MAX_EQUIPPED) {
    return { ids: [...cur, badgeId], status: 'equipped' };
  }
  if (replaceOldest) {
    return { ids: [...cur.slice(1), badgeId], status: 'replaced' };
  }
  return { ids: cur, status: 'full' };
}

/**
 * Zeigt bis zu 3 ausgerüstete Abzeichen als Pins auf dem eigenen oder fremden Profil.
 */
export function equippedStripHtml(ids, { clickable = true, emptyCta = false, hasAnyUnlocked = false, compact = false, icon = null } = {}) {
  const eq = normalizeEquipped(ids).map((id) => BADGE_BY_ID.get(id)).filter(Boolean);
  if (!eq.length) {
    if (emptyCta && hasAnyUnlocked) {
      return `<div class="eq-cta-wrap"><a class="link-btn eq-cta" href="#/abzeichen">${icon?.star || ''}Bis zu ${MAX_EQUIPPED} Abzeichen am Profil ausrüsten</a></div>`;
    }
    return '';
  }
  return `<div class="eq-strip${compact ? ' compact' : ''}" aria-label="Ausgerüstete Abzeichen">
    ${eq.map((b) => {
      const inner = `<img src="${escHtml(b.img)}" alt="" loading="lazy" decoding="async"><span class="eq-roman" aria-hidden="true">${escHtml(b.tierRoman)}</span>${compact ? '' : `<span class="eq-lbl">${escHtml(b.name)}</span>`}`;
      return clickable
        ? `<button class="eq-pill tier-${escHtml(b.tierKey)}" type="button" data-act="badge-open" data-id="${escHtml(b.id)}" title="${escHtml(b.name)} (${escHtml(b.tierLabel)})">${inner}</button>`
        : `<span class="eq-pill tier-${escHtml(b.tierKey)}" title="${escHtml(b.name)} (${escHtml(b.tierLabel)})">${inner}</span>`;
    }).join('')}
  </div>`;
}

function fmtDe(n) {
  return Math.round(Number(n) || 0).toLocaleString('de-DE');
}

/**
 * Wertet alle 36 Stufen-Abzeichen anhand von Karten, Wert, Sets, Tauschen, Sealed und Haltedauer aus.
 */
export function evaluateBadges({
  cards = [],
  trades = [],
  sales = [],
  totalEur = 0,
  setsStarted = 0,
  bestSetPct = 0,
  completeSets = 0,
  qtyOf = (c) => Math.max(1, Math.round(Number(c?.qty) || 1)),
  isSealed = (c) => c?.kind === 'sealed',
  holdingInfo = () => ({ days: null, longTerm: false }),
} = {}) {
  let cardCopies = 0;
  let sealedCopies = 0;
  let maxHoldDays = 0;
  let longTermCount = 0;
  let hasBuyDate = false;

  for (const c of cards || []) {
    if (!c) continue;
    const n = qtyOf(c);
    if (isSealed(c)) sealedCopies += n;
    else cardCopies += n;
    if (c.buy?.date) {
      hasBuyDate = true;
      const h = holdingInfo(c.buy.date);
      if (h?.days != null && h.days > maxHoldDays) maxHoldDays = h.days;
      if (h?.longTerm) longTermCount += n;
    }
  }

  for (const s of sales || []) {
    if (!s) continue;
    if (Number.isFinite(s.holdingDays) && s.holdingDays > maxHoldDays) maxHoldDays = s.holdingDays;
    if (s.longTerm) longTermCount += Math.max(1, Math.round(Number(s.qty) || 1));
    if (s.buyDate) hasBuyDate = true;
  }

  const valEur = Math.max(0, Math.round(Number(totalEur) || 0));
  const started = Math.max(0, Math.round(Number(setsStarted) || 0));
  const bestPct = Math.max(0, Math.min(100, Math.round(Number(bestSetPct) || 0)));
  const fullSets = Math.max(0, Math.round(Number(completeSets) || 0));
  const tradeCount = Array.isArray(trades) ? trades.length : 0;

  return BADGES.map((b) => {
    let rawProgress = 0;
    let hint = '';

    if (b.category === 'cards') {
      rawProgress = cardCopies;
      hint = `${fmtDe(Math.min(b.goal, cardCopies))} / ${fmtDe(b.goal)} ${b.goal === 1 ? 'Karte' : 'Karten'}`;
    } else if (b.category === 'value') {
      rawProgress = valEur;
      hint = `${fmtDe(Math.min(b.goal, valEur))} € / ${fmtDe(b.goal)} €`;
    } else if (b.category === 'sets') {
      if (b.id === 'sets-3' || b.id === 'sets-10') {
        rawProgress = started;
        hint = `${fmtDe(Math.min(b.goal, started))} / ${fmtDe(b.goal)} Sets begonnen`;
      } else if (b.id === 'sets-50pct' || b.id === 'sets-75pct') {
        rawProgress = bestPct;
        hint = `Bestes Set: ${bestPct} % / ${b.goal} %`;
      } else {
        rawProgress = fullSets;
        hint = `${fullSets} / ${b.goal} ${b.goal === 1 ? 'komplettes Set' : 'komplette Sets'}`;
      }
    } else if (b.category === 'trades') {
      rawProgress = tradeCount;
      hint = `${fmtDe(Math.min(b.goal, tradeCount))} / ${fmtDe(b.goal)} ${b.goal === 1 ? 'Tausch' : 'Tausche'}`;
    } else if (b.category === 'sealed') {
      rawProgress = sealedCopies;
      hint = `${fmtDe(Math.min(b.goal, sealedCopies))} / ${fmtDe(b.goal)} Sealed`;
    } else if (b.category === 'hold') {
      if (b.id === 'hold-30d' || b.id === 'hold-180d') {
        rawProgress = maxHoldDays;
        hint = hasBuyDate ? `${Math.min(b.goal, maxHoldDays)} / ${b.goal} Tage gehalten` : 'Kaufdatum bei einer Karte eintragen';
      } else {
        rawProgress = longTermCount;
        hint = hasBuyDate ? `${fmtDe(Math.min(b.goal, longTermCount))} / ${fmtDe(b.goal)} Stück ≥ 1 Jahr` : 'Kaufdatum bei einer Karte eintragen';
      }
    }

    const unlocked = rawProgress >= b.goal;
    const progress = Math.min(b.goal, Math.max(0, rawProgress));
    const pct = b.goal > 0 ? Math.max(0, Math.min(100, Math.round((progress / b.goal) * 100))) : 0;
    if (unlocked) hint = `${b.tierLabel} (Stufe ${b.tierRoman}) freigeschaltet`;

    return { ...b, unlocked, progress, max: b.goal, pct, hint };
  });
}

function readSeenRaw(ls) {
  if (ls && typeof ls.get === 'function') return ls.get(BADGES_KEY, null);
  try {
    if (typeof localStorage !== 'undefined') return localStorage.getItem(BADGES_KEY);
  } catch { /* egal */ }
  return null;
}

function writeSeen(ls, ids) {
  const json = JSON.stringify([...new Set(ids)]);
  if (ls && typeof ls.set === 'function') { ls.set(BADGES_KEY, json); return; }
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(BADGES_KEY, json);
  } catch { /* egal */ }
}

/**
 * Prüft auf neu freigeschaltete Abzeichen. Beim ersten Lauf werden bereits erreichte still markiert.
 */
export function checkNewUnlocks(evaluated, ls) {
  const unlocked = (evaluated || []).filter((b) => b.unlocked);
  const raw = readSeenRaw(ls);
  if (raw === null || raw === '') {
    writeSeen(ls, unlocked.map((b) => b.id));
    return [];
  }
  let seenList = [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) seenList = parsed;
  } catch { seenList = []; }
  const seen = new Set(seenList);
  const fresh = unlocked.filter((b) => !seen.has(b.id));
  if (fresh.length) {
    writeSeen(ls, [...seenList, ...fresh.map((b) => b.id)]);
  }
  return fresh;
}

function badgeCardHtml(b, icon, { compact = false, equipped = false } = {}) {
  return `<button class="badge-card tier-${escHtml(b.tierKey)}${b.unlocked ? ' on' : ' locked'}${equipped ? ' is-equipped' : ''}" type="button" data-act="badge-open" data-id="${escHtml(b.id)}" aria-label="${escHtml(b.name)} (${escHtml(b.tierLabel)}${equipped ? ', ausgerüstet' : b.unlocked ? ', freigeschaltet' : ', noch gesperrt'})">
    <span class="badge-art">
      <img src="${escHtml(b.img)}" alt="" loading="lazy" decoding="async">
      <span class="badge-roman" aria-hidden="true">${escHtml(b.tierRoman)}</span>
      ${equipped ? `<span class="badge-eq-mark" title="Am Profil ausgerüstet" aria-hidden="true">${icon?.star || '★'}</span>` : ''}
      ${b.unlocked ? '' : `<span class="badge-lock" aria-hidden="true">${icon?.lock || ''}</span>`}
    </span>
    <span class="badge-name">${escHtml(b.name)}</span>
    ${!b.unlocked && !compact ? `<span class="badge-mini-prog"><span style="width:${b.pct}%"></span></span>` : ''}
  </button>`;
}

/**
 * Kompakte Abzeichen-Vitrine im Profil: zeigt pro Disziplin den höchsten erreichten Rang (6 von 36) mit Link auf alle 36.
 */
export function profileBadgesHtml(evaluated, { icon } = {}) {
  const list = Array.isArray(evaluated) ? evaluated : [];
  const totalUnlocked = list.filter((b) => b.unlocked).length;
  const totalPct = list.length ? Math.round((totalUnlocked / list.length) * 100) : 0;

  // Je Disziplin das höchste freigeschaltete Abzeichen – oder Stufe I als nächstes Ziel
  const featured = CATEGORIES.map((cat) => {
    const items = list.filter((b) => b.category === cat.id).sort((a, b) => a.tier - b.tier);
    const unlocked = items.filter((b) => b.unlocked);
    return unlocked.length ? unlocked[unlocked.length - 1] : items[0];
  }).filter(Boolean);

  return `<section class="badge-sec">
    <div class="sec-head">
      <h2 class="sub-title">Abzeichen <span class="count">${totalUnlocked} von ${list.length}</span></h2>
      <a href="#/abzeichen">Alle ${list.length}</a>
    </div>
    <div class="badge-overall" aria-hidden="true"><span style="width:${totalPct}%"></span></div>
    <div class="badge-grid">
      ${featured.map((b) => badgeCardHtml(b, icon, { compact: true })).join('')}
    </div>
  </section>`;
}

/**
 * Vollansicht aller 36 Abzeichen (#/abzeichen), gruppiert in 6 Disziplinen × 6 Stufen.
 */
export function viewBadges(evaluated, { filter = 'all', equipped = [], icon } = {}) {
  if (typeof document !== 'undefined') document.title = 'Abzeichen · Cultor TCG';
  const list = Array.isArray(evaluated) ? evaluated : [];
  const eqIds = normalizeEquipped(equipped, list);
  const eqSet = new Set(eqIds);
  const unlockedCount = list.filter((b) => b.unlocked).length;
  const pct = list.length ? Math.round((unlockedCount / list.length) * 100) : 0;

  const filtered = list.filter((b) => (filter === 'unlocked' ? b.unlocked : filter === 'locked' ? !b.unlocked : true));

  const slotsHtml = [0, 1, 2].map((idx) => {
    const id = eqIds[idx];
    const b = id ? BADGE_BY_ID.get(id) : null;
    if (!b) return `<div class="eq-slot empty"><span>Platz ${idx + 1}</span><small>${unlockedCount ? 'Unten wählen' : 'Noch gesperrt'}</small></div>`;
    return `<div class="eq-slot on tier-${escHtml(b.tierKey)}">
      <button class="eq-slot-open" type="button" data-act="badge-open" data-id="${escHtml(b.id)}">
        <img src="${escHtml(b.img)}" alt="">
        <span><b>${escHtml(b.name)}</b><small>${escHtml(b.tierLabel)} · ${escHtml(b.tierRoman)}</small></span>
      </button>
      <button class="icon-btn eq-slot-x" type="button" data-act="badge-unequip" data-id="${escHtml(b.id)}" aria-label="${escHtml(b.name)} vom Profil ablegen">${icon?.close || '×'}</button>
    </div>`;
  }).join('');

  return `
    <div class="top-bar"><button class="glass-btn" type="button" data-act="back-profile" aria-label="Zurück">${icon?.back || ''}</button></div>
    <header class="page-hero"><div>
      <p class="eyebrow">Ruhmeshalle · 6 Disziplinen</p>
      <h1 class="display">Abzeichen</h1>
      <p class="hero-sub">${unlockedCount} von ${list.length} freigeschaltet (${pct} %) – bis zu ${MAX_EQUIPPED} kannst du am Profil zur Schau stellen.</p>
    </div></header>

    <div class="badge-overall lg" aria-hidden="true"><span style="width:${pct}%"></span></div>

    <section class="eq-sec">
      <h2 class="sub-title">Ausgerüstet am Profil <span class="count">${eqIds.length} von ${MAX_EQUIPPED}</span></h2>
      <div class="eq-slots">${slotsHtml}</div>
    </section>

    <div class="pills sort-pills" role="group" aria-label="Abzeichen filtern" style="margin-top:16px">
      <button class="pill" type="button" data-act="badge-filter" data-f="all" aria-pressed="${filter === 'all'}">Alle (${list.length})</button>
      <button class="pill" type="button" data-act="badge-filter" data-f="unlocked" aria-pressed="${filter === 'unlocked'}">Freigeschaltet (${unlockedCount})</button>
      <button class="pill" type="button" data-act="badge-filter" data-f="locked" aria-pressed="${filter === 'locked'}">Offen (${list.length - unlockedCount})</button>
    </div>

    ${CATEGORIES.map((cat) => {
      const catAll = list.filter((b) => b.category === cat.id);
      const catItems = filtered.filter((b) => b.category === cat.id);
      if (!catItems.length) return '';
      const catDone = catAll.filter((b) => b.unlocked).length;
      return `<section class="badge-cat">
        <h2 class="sub-title">${escHtml(cat.name)} <span class="count">${catDone} von ${catAll.length}</span></h2>
        <div class="badge-grid">
          ${catItems.map((b) => badgeCardHtml(b, icon, { equipped: eqSet.has(b.id) })).join('')}
        </div>
      </section>`;
    }).join('') || `<div class="empty"><p>In dieser Ansicht gibt es gerade keine Abzeichen.</p></div>`}`;
}

async function renderShareCardBlob(badge) {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  await new Promise((resolve, reject) => {
    img.onload = resolve;
    img.onerror = reject;
    img.src = badge.img;
  });
  const W = 1080;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = W;
  const g = c.getContext('2d');
  g.fillStyle = '#F5F3EE';
  g.fillRect(0, 0, W, W);

  // Prestige-Rahmen
  g.strokeStyle = badge.tierColor || '#2C5DB8';
  g.lineWidth = 18;
  g.strokeRect(36, 36, W - 72, W - 72);

  // Medaillon mittig zeichnen
  const size = 620;
  const x = (W - size) / 2;
  const y = 130;
  g.save();
  g.beginPath();
  if (typeof g.roundRect === 'function') g.roundRect(x, y, size, size, 48);
  else g.rect(x, y, size, size);
  g.clip();
  g.drawImage(img, x, y, size, size);
  g.restore();

  g.textAlign = 'center';
  g.fillStyle = badge.tierColor || '#2C5DB8';
  g.font = '700 30px system-ui, sans-serif';
  g.fillText(`${badge.tierLabel.toUpperCase()} · STUFE ${badge.tierRoman}`, W / 2, 820);

  g.fillStyle = '#161B24';
  g.font = '800 58px system-ui, sans-serif';
  g.fillText(badge.name, W / 2, 895);

  g.fillStyle = '#5B6370';
  g.font = '500 28px system-ui, sans-serif';
  g.fillText('CULTOR TCG', W / 2, 975);

  return new Promise((resolve, reject) => {
    c.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Canvas leer'))), 'image/jpeg', 0.9);
  });
}

/**
 * Öffnet das Detail-Blatt eines Abzeichens inklusive Teile-/Speicher-Funktion als Urkunden-Bild.
 */
export function openBadgeSheet(badge, ctx) {
  if (!badge) return;
  const isEq = Boolean(ctx.isEquipped);
  const eqCount = Number(ctx.equippedCount) || 0;
  const canEquip = badge.unlocked && typeof ctx.onToggleEquip === 'function';
  const eqBtnHtml = !canEquip ? ''
    : isEq
      ? `<button class="btn outline block" type="button" data-equip-btn>${ctx.icon?.star || ''}Vom Profil ablegen</button>`
      : eqCount < MAX_EQUIPPED
        ? `<button class="btn primary block" type="button" data-equip-btn>${ctx.icon?.star || ''}Am Profil ausrüsten (${eqCount}/${MAX_EQUIPPED})</button>`
        : `<button class="btn primary block" type="button" data-equip-btn data-replace="1">${ctx.icon?.star || ''}Gegen ältestes tauschen (${MAX_EQUIPPED}/${MAX_EQUIPPED})</button>`;

  ctx.openSheet(`
    <div class="badge-sheet">
      <div class="badge-sheet-art tier-${escHtml(badge.tierKey)}${badge.unlocked ? '' : ' locked'}">
        <img class="badge-sheet-img" src="${escHtml(badge.img)}" alt="${escHtml(badge.name)}">
        <span class="badge-roman lg" aria-hidden="true">${escHtml(badge.tierRoman)}</span>
        ${badge.unlocked ? '' : `<span class="badge-sheet-lock">${ctx.icon?.lock || ''}Noch gesperrt</span>`}
      </div>
      <span class="badge-tier-tag tier-${escHtml(badge.tierKey)}">${escHtml(badge.tierLabel)} · Stufe ${escHtml(badge.tierRoman)}</span>
      <h2 class="sheet-title">${escHtml(badge.name)}</h2>
      <p class="sheet-sub">${escHtml(badge.desc)}</p>
      ${badge.unlocked
        ? `<span class="badge-pill ok">${isEq ? 'Am Profil ausgerüstet' : 'Freigeschaltet'}</span>`
        : `<div class="badge-prog">
            <div class="badge-prog-track"><span class="badge-prog-fill" style="width:${badge.pct}%"></span></div>
            <span class="muted small">${escHtml(badge.hint)}</span>
          </div>`}
      ${eqBtnHtml ? `<div class="badge-sheet-eq">${eqBtnHtml}</div>` : ''}
      <div class="sheet-actions${badge.unlocked ? '' : ' single'}">
        ${badge.unlocked ? `<button class="btn outline" type="button" data-share-badge>${ctx.icon?.share || ''}Als Bild teilen / sichern</button>` : ''}
        <button class="btn outline" type="button" data-close>Schließen</button>
      </div>
    </div>`, (form) => {
    const eqBtn = form.querySelector('[data-equip-btn]');
    if (eqBtn) {
      eqBtn.addEventListener('click', () => {
        ctx.onToggleEquip(badge.id, { replaceOldest: eqBtn.dataset.replace === '1' });
      });
    }
    const shareBtn = form.querySelector('[data-share-badge]');
    if (!shareBtn) return;
    shareBtn.addEventListener('click', async () => {
      shareBtn.disabled = true;
      try {
        let blob;
        try {
          blob = await renderShareCardBlob(badge);
        } catch {
          const res = await fetch(badge.img);
          blob = await res.blob();
        }
        const fileName = `cultor-tcg-${badge.id}.jpg`;
        const file = new File([blob], fileName, { type: 'image/jpeg' });
        if (navigator.canShare?.({ files: [file] })) {
          await navigator.share({ files: [file], title: `Cultor TCG · ${badge.name}` });
          ctx.toast('Abzeichen geteilt');
          return;
        }
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
        ctx.toast('Abzeichen heruntergeladen');
      } catch (ex) {
        if (ex?.name !== 'AbortError') ctx.toast('Bild konnte nicht gespeichert werden.');
      } finally {
        shareBtn.disabled = false;
      }
    });
  });
}
