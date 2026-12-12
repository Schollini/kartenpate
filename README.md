# Kartenpate

Sammelkarten aus **Pokémon**, **One Piece** und **Yu-Gi-Oh!** scannen, den aktuellen Preis sehen und die Sammlung verwalten. Als Web-App fürs iPhone, gebaut wie Pflanzpate.

## Was die App kann

**Scannen:** Auf der Startseite auf die Kartenfläche mit dem Plus tippen, Karte fotografieren. Google Gemini liest Name, Nummer und Set vom Foto ab, die App sucht die Karte in der freien Kartendatenbank TCGdex und holt den Preis. Die Karte landet sofort in der Sammlung, mit dem offiziellen Kartenbild aus der Datenbank, Name, Set, Nummer und Preis. Dein Foto dient zum Erkennen. Hat die Datenbank kein Bild (oft bei japanischen Karten), bietet die App „Mein Foto als Bild verwenden“ an: Die KI liefert die vier Ecken, die App schneidet die Karte aus und zieht sie gerade. „Nächste Karte scannen“ öffnet gleich wieder die Kamera.

**Wenn mehrere Karten passen:** Ist z. B. die Zahl nach dem Schrägstrich nicht lesbar, zeigt die App die passenden Karten mit Katalogbild zur Auswahl. Findet sie gar nichts, kann man selbst suchen („Glurak 4/102“) oder die Karte ohne Preis speichern.

**Preise:** Trendpreis aus dem Cardmarket-Preisführer, dazu „Ab“, Durchschnitt 7 und 30 Tage. Normal, Holo und Reverse Holo lassen sich umschalten. Hat Cardmarket keinen Preis, zeigt die App den TCGplayer-Marktpreis in Dollar. Die Preise kommen nie von der KI.

**Sammlung:** Oben der Gesamtwert (lässt sich mit dem Auge daneben ausblenden), darunter drei Ansichten:

- **Alle Karten:** Raster, sortierbar nach Neueste, Wert und Name, mit Suche nach Name, Set, Nummer oder Sprache. Neben jedem Preis steht klein in Grün oder Rot, wie viel Prozent der heutige Trendpreis über oder unter dem 7-Tage-Schnitt auf Cardmarket liegt.
- **Sets:** jedes Set als Zeile mit Kartenzahl, Fortschritt („4 von 165“) und Wert. Ein Tipp öffnet das Set mit allen Karten nach Nummer und einem Fortschrittsbalken.
- **Kurse:** wie eine Aktienliste. „Kurse aktualisieren“ holt alle Preise, darunter Gestiegen und Gefallen mit Prozent und ▲/▼, oben die Veränderung der ganzen Sammlung. Zeiträume: seit der letzten Aktualisierung, 7 und 30 Tage (heutiger Trend gegenüber dem Cardmarket-Durchschnitt) und seit dem Scan.
- **Alben:** eigene Zusammenstellungen wie „Tauschordner“. Neues Album anlegen, Karten auswählen (antippen legt sie hinein oder nimmt sie heraus), umbenennen oder löschen über den Stift oben rechts. Eine Karte kann in mehreren Alben stecken; auf der Kartenseite unter „Alben“ lässt sie sich zuordnen. Die Preise werden einmal am Tag beim Öffnen still aktualisiert, oder sofort über den Knopf oben rechts. Jede Karte merkt sich ihren Preisverlauf.

**Kartenseite:** Das Kartenbild (antippen zum Vergrößern) mit dem Hinweis, dass es aus der Datenbank stammt und von der eigenen Karte abweichen kann (zeigt es eine andere Sprache als die Karte, steht das dabei), Preis, **Preisentwicklung** (sofort: Cardmarket-Durchschnitte 30 Tage, 7 Tage, gestern und heutiger Trend; dazu der eigene Verlauf, ein Punkt pro Tag mit Aktualisierung; Diagramm zum Antippen), Angaben zur Karte, Link zu Cardmarket, „Eigenes Bild einfügen“ bzw. „Wieder Katalogbild verwenden“, „Andere Karte zuordnen“ und Entfernen.

**Profil:** Dein persönlicher Bereich mit Profilbild (antippen: Bild aus Fotos oder Kamera wählen, wird quadratisch zugeschnitten und klein gespeichert) und Name, Anzahl Karten, Gesamtwert und Anzahl Sets. Ein Tipp auf „Karten“ öffnet die Sammlung, auf „Sets“ die Sammlung nach Sets sortiert, auf „Wert“ blendet den Gesamtwert aus oder ein. Darunter die **Vitrine**: bis zu 12 Lieblingskarten in eigener Reihenfolge, im Kreis angeordnet. Nach links oder rechts wischen dreht den Kreis weiter; nach der letzten Karte kommt wieder die erste, in beide Richtungen, ein Tipp auf eine hintere Karte holt sie nach vorn, ein Tipp auf die vordere öffnet sie. Unter „Bearbeiten“ Karten hinzufügen, mit den Pfeilen sortieren und herausnehmen. Auf jeder Kartenseite gibt es außerdem „In die Vitrine stellen“.

**Einstellungen:** über das Zahnrad oben rechts im Profil: Gemini-Schlüssel, KI-Modell, Gesamtwert anzeigen, Darstellung (hell, dunkel, wie das Gerät), Sicherung erstellen und laden, alle Karten löschen.

**Sprache:** Die KI erkennt beim Scannen selbst, in welcher Sprache die Karte gedruckt ist (am Regeltext, nicht am Namen), und speichert sie mit der Karte. Name und Set stehen dann in dieser Sprache. Auf der Kartenseite lässt sich die Sprache korrigieren. Der Cardmarket-Preis aus dem Preisführer gilt für alle Sprachen zusammen.

## Drei Spiele

Die KI erkennt beim Scannen selbst, zu welchem Spiel die Karte gehört.

| Spiel | Kartendaten und Bilder | Preis |
|---|---|---|
| Pokémon | TCGdex (Ersatzbilder: Pokémon TCG API) | Cardmarket-Preisführer in Euro, mit 7- und 30-Tage-Schnitt |
| One Piece | optcgapi.com, erkannt über die Kartennummer (z. B. OP01-120); normale, Parallel- und Alternate-Art-Version zur Auswahl | TCGplayer-Marktpreis in Dollar, umgerechnet in Euro |
| Yu-Gi-Oh! | YGOPRODeck, erkannt über den Set-Code (z. B. LOB-DE001, abgefragt als LOB-EN001) | TCGplayer-Preis dieser Ausgabe in Dollar (umgerechnet), dazu „ab“ auf Cardmarket in Euro |

Dollar-Preise rechnet die App mit dem EZB-Referenzkurs um (frankfurter.dev, einmal am Tag) und zeigt sie als „≈ … €“. Für One Piece und Yu-Gi-Oh! gibt es keine 7- oder 30-Tage-Durchschnitte; die Prozentangabe neben dem Preis und die Kurse „7 Tage“/„30 Tage“ gibt es deshalb nur bei Pokémon. „Seit letztem Mal“ und „Seit Scan“ gehen bei allen.

In der Sammlung schaltet man oben zwischen den Spielen um; Alle Karten, Sets, Alben und Kurse gelten jeweils für das gewählte Spiel. Im Profil steht für jedes Spiel eine eigene Vitrine, untereinander in der Reihenfolge Pokémon, One Piece, Yu-Gi-Oh!.

YGOPRODeck bittet darum, Bilder nicht ständig direkt von ihrem Server zu laden. Die App lädt in Listen nur die kleinen Bilder, der Browser hält sie im Zwischenspeicher. Herunterladen und selbst speichern lässt der Server nicht zu.

## Gemini-Schlüssel

Wie bei Pflanzpate trägt jeder seinen eigenen kostenlosen Schlüssel ein (aistudio.google.com/apikey). Er bleibt auf dem Gerät. Läuft Pflanzpate im selben Browser unter schollini.github.io, bietet die App an, den Schlüssel von dort zu übernehmen.

Nur das eine Foto geht zum Erkennen an Google und wird danach verworfen. Alles andere bleibt auf dem Gerät. Es gibt keinen eigenen Server und keine laufenden Kosten.

## Aufs iPhone holen

1. Die Adresse der App in **Safari** öffnen.
2. Unten auf **Teilen** tippen, dann **Zum Home-Bildschirm**.
3. Die App ab jetzt über das Icon auf dem Home-Bildschirm öffnen.

Wichtig: Die Daten gehören zu der App auf dem Home-Bildschirm. Was du im normalen Safari-Tab einträgst, siehst du dort nicht.

## Technik

- Reines HTML, CSS und JavaScript, ohne Build-Schritt, läuft auf GitHub Pages
- Speicher: IndexedDB im Browser. Kartendaten in `cards`; eigene Kartenbilder (nur wo man eins hinterlegt) in `photos` als Bild-Text (data:-Adresse), nie als Blob, weil Safari Blobs als Dateien ablegt, die beim erneuten Speichern verschwinden können. Die Katalogbilder kommen von TCGdex (`assets.tcgdex.net`); fehlt das Bild in der Kartensprache, nimmt die App das englische, und hat TCGdex gar keins, das Bild der Pokémon TCG API (`images.pokemontcg.io`). Bei japanischen, koreanischen und chinesischen Karten entfallen die englischen Ersatzbilder, weil es dort andere Karten wären.
- Neu zeichnen: Bleibt man auf derselben Seite (z. B. Gesamtwert ein- oder ausblenden), gleicht `morph` in `js/app.js` nur die geänderten Stellen ab. Kartenbilder werden nicht neu geladen und flackern nicht.
- Offline-Nutzung über einen Service Worker
- Kartenerkennung: Google Gemini (`js/ai.js`), Antwort als JSON nach festem Schema
- Kartendaten und Preise: TCGdex API v2 (`js/tcg.js`), frei und ohne Schlüssel. Die Cardmarket-Preise stammen aus dem offiziellen Cardmarket-Preisführer.
- Schrift: Bricolage Grotesque (SIL Open Font License, siehe `fonts/OFL.txt`)

So findet die App die Karte (`findCard` in `js/tcg.js`):

1. In der Sprache der Karte nach dem Namen suchen und nach der Nummer filtern. Klappt das nicht, ohne Zusatz („Glurak“ statt „Glurak-ex“).
2. Zusätzlich alle Sets mit der aufgedruckten Kartenzahl (z. B. 165) durchsehen. Das findet die Karte auch, wenn der Name falsch gelesen wurde.
3. Ohne Treffer: dasselbe auf Englisch.
4. Die Treffer nach Name, Nummer, Kartenzahl, KP und Set-Name bewerten. Liegt eine klar vorne, wird sie gespeichert, sonst wählt man aus.

## Neue Version veröffentlichen

Bei jeder Änderung die Versionsnummer an drei Stellen gleich erhöhen:
`APP_VERSION` in `js/app.js`, `version.json` und `CACHE` in `sw.js`.

Kommt ein neues Modul unter `js/` dazu, gehört es in die Liste `ASSETS` in `sw.js` und als `<link rel="modulepreload">` in `index.html`.

## GitHub Pages einschalten

Im Repository unter **Settings › Pages** bei „Source“ **Deploy from a branch** wählen, Branch **main**, Ordner **/ (root)**. Nach ein bis zwei Minuten läuft die App unter `https://<name>.github.io/<repository>/`.
