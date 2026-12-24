/* Cultor TCG – Preise auf Cardmarket ablesen (Fassung 1)
   Läuft nur, wenn du es auf einer geöffneten Cardmarket-Seite selbst startest: Teilen → „Cultor Preise“.
   Es öffnet nacheinander die Seiten, die auch „Auf Cardmarket ansehen“ öffnet, und merkt sich das günstigste Angebot
   in Sprache und Zustand deiner Karte. Verschickt wird nichts, das Ergebnis landet nur in deiner Zwischenablage.
   Fragt Cardmarket, ob du ein Mensch bist, oder bittet um eine Pause, hört es sofort auf. */
(() => {
  const FASSUNG = 1;
  const PAUSE = 3000; // zwischen zwei Seiten, wie beim Blättern von Hand
  const HOECHSTENS = 40; // Karten pro Durchgang
  const SEITE = 50; // so viele Angebote zeigt Cardmarket auf einmal
  const ZUSTAND = ['MT', 'NM', 'EX', 'GD', 'LP', 'PL', 'PO'];
  const SPIEL = { p: 'Pokemon', o: 'OnePiece', y: 'YuGiOh' };
  const SPRACHE = {
    1: ['englisch', 'english'], 2: ['französisch', 'french'], 3: ['deutsch', 'german'], 4: ['spanisch', 'spanish'],
    5: ['italienisch', 'italian'], 6: ['s-chinesisch', 's-chinese', 'vereinfachtes chinesisch', 'simplified chinese'],
    7: ['japanisch', 'japanese'], 8: ['portugiesisch', 'portuguese'], 9: ['russisch', 'russian'],
    10: ['koreanisch', 'korean'], 11: ['t-chinesisch', 't-chinese', 'traditionelles chinesisch', 'traditional chinese'],
    12: ['niederländisch', 'holländisch', 'dutch'], 13: ['polnisch', 'polish'],
  };
  const NAMEN = Object.values(SPRACHE).flat();

  // ---------- Auftrag aus der Adresse: #cultor=1_p733794-3-n-2_… (Spiel und Cardmarket-Nummer, Sprache, Reverse Holo, Zustand)
  const karteAus = (id) => {
    const m = /^([poy])(\d{1,9})-(\d{1,2})-([nrx])-([1-7])$/.exec(id);
    return m && SPRACHE[m[3]] ? { id, spiel: SPIEL[m[1]], cm: m[2], sprache: Number(m[3]), reverse: m[4], zustand: Number(m[5]) } : null;
  };
  const auftrag = () => {
    const m = /[#&]cultor=1_([\w-]+)/.exec(location.hash);
    return m ? m[1].split('_').map(karteAus).filter(Boolean).slice(0, HOECHSTENS) : [];
  };
  const adresse = (k) => `/de/${k.spiel}/Products?idProduct=${k.cm}&language=${k.sprache}&minCondition=${k.zustand}`
    + (k.reverse === 'x' ? '' : `&isReverseHolo=${k.reverse === 'r' ? 'Y' : 'N'}`);

  // ---------- Seite lesen
  const letztes = (el, wahl) => [...el.querySelectorAll(wahl)].pop();
  const cent = (text) => {
    const m = /(\d{1,3}(?:\.\d{3})+|\d+),(\d{2})\s*€/.exec(text || '');
    return m ? Number(m[1].replace(/\./g, '')) * 100 + Number(m[2]) : 0;
  };
  // Stehen mehrere Beträge da, gilt der hervorgehobene
  const preisVon = (zeile) => {
    const feld = zeile.querySelector('.price-container') || zeile.querySelector('.col-offer');
    if (!feld) return 0;
    for (const el of [letztes(feld, '.color-primary'), letztes(feld, '.text-nowrap'), feld]) {
      const c = cent(el?.textContent);
      if (c) return c;
    }
    return 0;
  };
  const zustandVon = (zeile) => {
    const el = zeile.querySelector('.article-condition');
    const kurz = (el?.querySelector('.badge') || el)?.textContent.trim().toUpperCase();
    return ZUSTAND.indexOf(kurz) + 1 || ZUSTAND.indexOf((/condition-([a-z]{2})\b/i.exec(el?.className) || [])[1]?.toUpperCase()) + 1;
  };
  // Sprache und Ausführung stehen als Beschriftung an kleinen Bildern
  const schild = (el) => (['aria-label', 'title', 'data-bs-original-title', 'data-original-title', 'data-bs-title'].map((a) => el.getAttribute(a)).find(Boolean) || '').trim();
  const merkmale = (zeile) => [...(zeile.querySelector('.product-attributes') || zeile).querySelectorAll('*')].map((el) => schild(el).toLowerCase());
  const da = (el) => !!el && !el.hidden && !el.classList.contains('d-none') && !/display:\s*none/i.test(el.getAttribute('style') || '');

  // Ergebnis: { name, angebote: [[Cent, Zustand 1–7]], mehr } oder null, wenn die Seite nicht zu verstehen ist
  const lesen = (doc, k, suche) => {
    const h1 = doc.querySelector('.page-title-container h1, h1');
    const name = [...(h1?.childNodes || [])].map((n) => n.textContent.trim()).find(Boolean);
    const zeilen = [...doc.querySelectorAll('.article-row')];
    if (!name || (!zeilen.length && !doc.querySelector('.noResults'))) return null;
    // Hat Cardmarket den Filter behalten?
    const f = new URLSearchParams(suche);
    const nurSprache = f.get('language') === String(k.sprache);
    const nurReverse = f.get('isReverseHolo') === 'Y';
    const angebote = [];
    for (const z of zeilen) {
      const preis = preisVon(z);
      const zustand = zustandVon(z);
      const m = merkmale(z);
      const sprache = m.find((t) => NAMEN.includes(t));
      if (!preis || !zustand || (!sprache && !nurSprache)) {
        if (!angebote.length) return null; // vielleicht genau das günstigste: lieber kein Preis als ein falscher
        continue;
      }
      if (zustand > k.zustand || (sprache && !SPRACHE[k.sprache].includes(sprache))) continue;
      const reverse = m.some((t) => t.includes('reverse'));
      if (k.reverse === 'n' ? reverse : k.reverse === 'r' && !reverse && !nurReverse) continue;
      angebote.push([preis, zustand]);
    }
    return { name, angebote, mehr: zeilen.length >= SEITE || da(doc.querySelector('#loadMoreButton')) };
  };
  // Ist die Seite nicht zu verstehen, hilft ihr Aufbau beim Reparieren: Bausteine, Beträge, Zustände und Sprachen.
  // Alle anderen Texte (etwa Namen von Verkäufern) werden zu „…“.
  const WORTE = [...NAMEN, ...ZUSTAND, 'Mint', 'Near Mint', 'Excellent', 'Good', 'Light Played', 'Played', 'Poor', 'Reverse Holo'].map((w) => w.toLowerCase());
  const BETRAG = /\d[\d.,]*\s*[€$£]|[€$£]\s*\d[\d.,]*/;
  const nurBekanntes = (t) => (/^\d{0,4}$/.test(t) || WORTE.includes(t.toLowerCase()) ? t : BETRAG.exec(t)?.[0] || '…');
  const baustein = (el) => el.localName + [...el.classList].slice(0, 8).map((c) => `.${c}`).join('');
  const skizze = (el) => {
    const text = el.children.length ? '' : el.textContent.trim();
    return baustein(el) + (schild(el) && `[${nurBekanntes(schild(el))}]`) + (text && `"${nurBekanntes(text)}"`)
      + (el.children.length ? `(${[...el.children].slice(0, 12).map(skizze).join(' ')})` : '');
  };
  const berichtVon = (doc, suche) => {
    const blaetter = [...doc.body.querySelectorAll('*')].filter((e) => !e.children.length);
    // Vom ersten Zustand nach oben, bis auch ein Betrag dabei ist: das ist die Zeile eines Angebots
    const zustand = blaetter.find((e) => ZUSTAND.includes(e.textContent.trim().toUpperCase()));
    let el = zustand || blaetter.filter((e) => BETRAG.test(e.textContent)).pop() || doc.body;
    for (let i = 0; i < 12 && el !== doc.body && (zustand ? !BETRAG.test(el.textContent) : i < 5); i += 1) el = el.parentElement;
    const kette = [];
    for (let e = el; e && e !== doc.body; e = e.parentElement) kette.unshift(baustein(e));
    return JSON.stringify({ cultor: 'bericht', fassung: FASSUNG, filter: suche, titel: doc.title.slice(0, 80), ueberschrift: !!doc.querySelector('h1'),
      zeilen: doc.querySelectorAll('.article-row').length, leer: !!doc.querySelector('.noResults'), kette: kette.join(' > ').slice(0, 800), aufbau: skizze(el).slice(0, 3000) });
  };
  // Je Zustand „in diesem oder besser“: günstigstes Angebot in Cent und Anzahl. 0 = keins, -1 = steht vielleicht weiter hinten
  const stufen = (k, s) => ZUSTAND.slice(0, k.zustand).map((_, i) => {
    const p = s.angebote.filter(([, z]) => z <= i + 1).map(([c]) => c);
    return [p.length ? Math.min(...p) : s.mehr ? -1 : 0, p.length];
  });

  // ---------- Anzeige unten auf der Seite
  document.getElementById('cultor-preise')?.remove(); // ein früherer Durchgang hört damit auf
  const STIL = `*{box-sizing:border-box;margin:0}
.k{margin:0 auto;max-width:520px;padding:18px 18px calc(18px + env(safe-area-inset-bottom));background:#14181F;color:#F2F4F8;border-radius:22px 22px 0 0;box-shadow:0 -10px 40px rgba(0,0,0,.45);font:16px/1.4 -apple-system,system-ui,sans-serif;text-align:left}
h2{font-size:19px;font-weight:700}
p{color:#A9B2C0;font-size:15px;margin-top:4px}
.b{height:6px;border-radius:3px;background:#2A313C;margin:14px 0 6px;overflow:hidden}.b i{display:block;height:100%;width:0;background:#6E9BFF;transition:width .3s}
ul{list-style:none;padding:0;max-height:32vh;overflow:auto;margin-top:8px}
li{display:flex;justify-content:space-between;gap:14px;padding:9px 0;border-top:1px solid #262D38;font-size:15px}
li span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}li b{white-space:nowrap;font-variant-numeric:tabular-nums}li.x b{color:#A9B2C0;font-weight:500}
.t{display:flex;gap:10px;margin-top:14px}
button{flex:1;min-height:50px;border:0;border-radius:14px;font:600 16px -apple-system,system-ui,sans-serif;background:#2A313C;color:#F2F4F8}
button.h{background:#6E9BFF;color:#0B0E13}
textarea{width:100%;height:80px;margin-top:10px;border-radius:12px;border:1px solid #2A313C;background:#0E1116;color:#F2F4F8;padding:10px;font-size:16px}`;
  const bau = (tag, klasse = '', text = '') => { const e = document.createElement(tag); if (klasse) e.className = klasse; if (text) e.textContent = text; return e; };
  const halter = bau('div');
  halter.id = 'cultor-preise';
  halter.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:2147483647';
  const wurzel = halter.attachShadow({ mode: 'open' });
  try { const s = new CSSStyleSheet(); s.replaceSync(STIL); wurzel.adoptedStyleSheets = [s]; } catch { wurzel.append(bau('style', '', STIL)); }
  const kasten = bau('div', 'k');
  const titel = bau('h2');
  const satz = bau('p');
  const balken = bau('div', 'b');
  const fuell = bau('i');
  balken.append(fuell);
  const liste = bau('ul');
  const tasten = bau('div', 't');
  kasten.append(titel, satz, balken, liste, tasten);
  wurzel.append(kasten);
  document.body.append(halter);
  const taste = (text, fn, haupt) => { const b = bau('button', haupt ? 'h' : '', text); b.type = 'button'; b.addEventListener('click', fn); return b; };
  const zeige = (t, s) => { titel.textContent = t; satz.textContent = s; };
  const euro = (c) => `${(c / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
  const zeile = (name, preis, klasse = '') => {
    const li = bau('li', klasse);
    li.append(bau('span', '', name), bau('b', '', preis));
    liste.prepend(li);
  };

  // ---------- Ablauf
  const preise = [];
  let bericht = '';
  let stopp = false;
  let fertig = false;
  let wach = null;
  // Bildschirm anlassen. Klappt es direkt nach dem Teilen-Menü noch nicht, dann bei der nächsten Karte.
  const wachBleiben = () => { if (!wach || wach.released) navigator.wakeLock?.request('screen').then((w) => { if (fertig) w.release(); else wach = w; }).catch(() => {}); };
  const kopierer = (text, danach) => async (e) => {
    const b = e.currentTarget;
    try { await navigator.clipboard.writeText(text); } catch {
      // Zwischenablage gesperrt: Text zum Selbstkopieren zeigen
      const feld = bau('textarea');
      feld.value = text;
      feld.readOnly = true;
      kasten.insertBefore(feld, tasten);
      feld.focus();
      feld.select();
      zeige('Bitte selbst kopieren', `Halte den Text gedrückt, dann „Kopieren“. ${danach}`);
      return;
    }
    b.textContent = 'Kopiert ✓';
    zeige('Kopiert', danach);
  };
  const schluss = (t, s) => {
    fertig = true;
    wach?.release().catch(() => {});
    zeige(t, s);
    const knoepfe = [taste('Schließen', () => halter.remove())];
    if (bericht) knoepfe.unshift(taste('Bericht', kopierer(bericht, 'Schick den Text dem Entwickler von Cultor TCG. Darin steht nur, wie die Seite aufgebaut ist.'), !preise.length));
    if (preise.length) knoepfe.unshift(taste('Kopieren', kopierer(JSON.stringify({ cultor: 1, fassung: FASSUNG, preise }), 'Geh zurück zu Cultor TCG und tipp dort auf „Einfügen“.'), true));
    tasten.replaceChildren(...knoepfe);
  };
  const warte = (ms) => new Promise((r) => { setTimeout(r, ms); });
  // „Nur einen Moment…“: Die Sicherheitsabfrage von Cardmarket beantwortest nur du selbst
  const abfrage = (doc) => !doc.querySelector('.article-row')
    && (!!doc.querySelector('#challenge-form, #challenge-running, #challenge-error-text, .cf-turnstile') || /^(nur einen moment|einen moment|just a moment)/i.test(doc.title.trim()));

  const los = async () => {
    if (!/(^|\.)cardmarket\.com$/.test(location.hostname)) { schluss('Hier ist kein Cardmarket', 'Tipp in Cultor TCG auf „Preise holen“ und starte „Cultor Preise“ auf der Seite, die dann aufgeht.'); return; }
    if (abfrage(document)) { schluss('Cardmarket fragt erst nach', 'Beantworte zuerst die Sicherheitsabfrage auf der Seite. Starte „Cultor Preise“ danach noch einmal.'); return; }
    const karten = auftrag();
    if (!karten.length) { schluss('Keine Karten dabei', 'Tipp in Cultor TCG auf „Preise holen“. Dann weiß ich, welche Karten du brauchst.'); return; }
    const alle = karten.length === 1 ? '1 Karte' : `${karten.length} Karten`;
    tasten.replaceChildren(taste('Stopp', () => { stopp = true; }));
    let unklar = 0;
    for (const [i, k] of karten.entries()) {
      wachBleiben();
      zeige('Preise werden abgelesen', `Karte ${i + 1} von ${karten.length}. Lass die Seite so lange offen.`);
      fuell.style.width = `${Math.round((i / karten.length) * 100)}%`;
      let doc = document;
      let suche = location.search;
      const f = new URLSearchParams(suche);
      // Die erste Karte ist die Seite, die schon offen ist
      if (i || f.get('language') !== String(k.sprache) || f.get('minCondition') !== String(k.zustand)) {
        await warte(PAUSE);
        if (stopp || !halter.isConnected) break;
        const antwort = await fetch(adresse(k)).catch(() => null);
        if (!antwort) { schluss('Keine Verbindung', `${preise.length} von ${alle} sind fertig. Den Rest holst du beim nächsten Mal.`); return; }
        doc = new DOMParser().parseFromString(await antwort.text(), 'text/html');
        suche = new URL(antwort.url || adresse(k), location.href).search;
        if (abfrage(doc) || (!antwort.ok && antwort.status !== 404)) {
          schluss('Cardmarket möchte eine Pause', `${preise.length} von ${alle} sind fertig. Hol den Rest später. Kommt beim Neuladen eine Sicherheitsabfrage, beantworte sie selbst.`);
          return;
        }
      }
      const s = lesen(doc, k, suche);
      if (!s) {
        zeile(`Karte ${k.cm}`, 'nicht lesbar', 'x');
        bericht ||= berichtVon(doc, suche);
        unklar += 1;
        if (unklar === 3) break;
        continue;
      }
      unklar = 0;
      const st = stufen(k, s);
      preise.push([k.id, st.map(([c]) => c), st.map(([, n]) => n), new Date().toISOString()]);
      const [c] = st[st.length - 1];
      zeile(s.name, c > 0 ? euro(c) : 'kein Angebot', c > 0 ? '' : 'x');
    }
    if (!halter.isConnected) return;
    if (!stopp && (unklar === 3 || !preise.length)) {
      schluss('Seite nicht erkannt', 'Sie ist anders aufgebaut als gedacht. Tipp auf „Bericht“ und schick den kopierten Text dem Entwickler, dann lässt sich das reparieren.');
      return;
    }
    if (!stopp) fuell.style.width = '100%';
    schluss(stopp ? 'Angehalten' : 'Fertig', `${preise.length} von ${alle} abgelesen.${preise.length ? ' Jetzt „Kopieren“, dann zurück zu Cultor TCG.' : ''}`);
  };
  los().catch((e) => schluss('Da ging etwas schief', String(e?.message || e)));
  // Vom Kurzbefehl gestartet: gleich zurückmelden, das Ablesen läuft auf der Seite weiter
  if (typeof completion === 'function') completion(); // eslint-disable-line no-undef
})();
