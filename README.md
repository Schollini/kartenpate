# Cultor TCG

Sammelkarten aus **Pokémon**, **One Piece** und **Yu-Gi-Oh!** scannen, den aktuellen Preis sehen und die Sammlung verwalten. Als Web-App fürs iPhone, gebaut wie Cultor Flora. (Bis 2.0.2 hieß die App „Kartenpate“.)

## Neu in 2.15.20 (und 2.15.18, 2.15.19): Karten sicherer erkennen, versiegelte Boxen im normalen Scan

Rückmeldung: Vor allem One-Piece-Karten machten Probleme, versiegelte Boxen (One Piece, Yu-Gi-Oh!) wurden gar nicht erkannt.

- **Boxen, Booster und Decks:** Der normale Scan, der Stapel und „Preis checken“ erkennen jetzt auch Verpackungen und suchen gleich im Sealed-Katalog weiter. Vorher hieß es „Keine Karte erkannt“. Bei One Piece hilft die aufgedruckte Kennung (z. B. OP-09); welche Erweiterung dazugehört, ergibt sich aus der täglichen Kartenliste. Asiatische und europäische Ausgaben werden unterschieden.
- **One Piece:** Lesefehler in der Nummer werden ausgebessert (0P01-12O). Neue Decks, die die Kartendatenbank noch nicht kennt (z. B. ST-37, ST-38), kommen aus der Cardmarket-Liste. Ausgaben aus Boostern, Decks und Turnieren stehen zusammen zur Auswahl. Ein Stern neben der Seltenheit verrät neuere Parallel-Karten: „Wahrscheinlich diese“ steht dann vorn. (Frühe Sets wie OP01 haben keinen Stern, dort fragt die App ohne Vorschlag.) DON!!-Karten werden gefunden.
- **Name gegen Nummer prüfen (One Piece, Yu-Gi-Oh!):** Passen sie nicht zusammen, liest die App die Karte vergrößert noch einmal und fragt nach, statt eine falsche Karte zu speichern.
- **Yu-Gi-Oh!:** Speed-Duel-Codes (SS01-DEA01) und alte Codes ohne Sprachkürzel werden gefunden.
- **Google überlastet:** Überlastete KI-Modelle kommen für fünf Minuten ans Ende der Reihe, statt bei jedem Scan über eine Minute zu warten.
- **Pokémon:** Widerspricht die aufgedruckte Kartenzahl dem gefundenen Set, sucht die App in den passenden Sets und fragt nach.

## Neu in 2.15.17: Wertverlauf der Sammlung

Ein Tipp auf „Deine Sammlung“ auf der Startseite öffnet den Verlauf des Gesamtwerts (7 Tage, 30 Tage, alles), getrennt nach neuen Karten und Preisänderungen. Berechnet aus den je Karte gemerkten Preisen; entfernte oder verkaufte Karten fehlen auch rückwirkend. „Depot-Verlauf“ unter Kurse rechnet jetzt genauso.

## Neu in 2.15.13: Set-Logos für (fast) alle Sets

Wunsch: In der Set-Liste fehlten bei vielen Sets die Logos (z. B. Promos, ältere Sets), stattdessen stand nur das Kürzel da.

- **Mehr Quellen:** Erst das deutsche Logo von TCGdex, dann das englische (TCGdex hat bei 117 von 166 deutschen Sets kein Logo, auf Englisch oft schon), dann das Logo der Pokémon TCG API (kennt ältere Sets und die Black-Star-Promos), dann das Set-Symbol. Erst wenn nichts davon da ist, bleibt das Kürzel.
- Die Pokémon TCG API zeigt bei unbekannten Sets eine Kartenrückseite; die App erkennt das und nimmt die nächste Quelle.
- **Neu nachsehen:** Gemerkte Set-Angaben werden einmal neu geladen; Sets ohne Logo alle zwei Wochen, damit neue Logos von selbst auftauchen.
- Noch ohne Logo in allen Quellen (Stand 20.12.2026): 30 Jahre, MEP Black Star Promos, Delta-Herrschaft.

## Neu in 2.15.12 (und 2.15.11): Quer fotografierte Karten kommen aufrecht heraus

Wenn das iPhone flach über der Mappe liegt, speichert die Kamera das Foto oft quer. Die KI sagt jetzt zusätzlich, zu welchem Rand des Fotos der Kartenname zeigt (oben, rechts, unten, links). In 2.15.11 war das als Drehung in Grad gefragt, das hat die KI verwechselt. Das eigene Kartenbild wird danach immer aufrecht ausgeschnitten, egal wie das Foto gedreht ist. Kostet keine zusätzliche Anfrage.

## Neu in 2.15.10: Zuschnitt prüft die Kartenform

Die App sucht den Rand jetzt auch nach innen (wenn die KI die Ecken zu weit außen setzt, z. B. bis in die Mappenhülle). Aus allen gefundenen Linien nimmt sie die Kombination, die das Seitenverhältnis einer Karte (63 × 88) hat und die deutlichsten Kanten. Auf hellem Untergrund erkennt sie die schwache Außenkante am gleichmäßigen Abstand zur inneren Linie.

## Neu in 2.15.9: Großzügigerer Zuschnitt

Die App sucht den Kartenrand jetzt in einem breiteren Streifen (8 % statt 5 % um jede Kante) und nimmt bei mehreren Linien die äußerste. Findet sie keine klare Kante, bleibt ein Sicherheitsrand von 3 %. Lieber etwas Hintergrund als ein abgeschnittener Rand. Ohne Ecken wird der Ausschnitt auf Kartenform erweitert, damit die Anzeige nichts abschneidet.

## Neu in 2.15.8: Eigenes Foto ohne abgeschnittenen Rand

Die Ecken, die die KI angibt, liegen oft ein Stück innerhalb der Karte. Beim eigenen Foto fehlte dann unten oder rechts ein Streifen vom Kartenrand. Jetzt sucht die App um jede Kante herum selbst nach dem echten Kartenrand und schneidet dort. Findet sie keinen klaren Rand, lässt sie lieber etwas mehr Platz. Gilt auch für Karten, die aus einem Mappenfoto ausgeschnitten werden.

## Neu in 2.15.7: Eigenes Foto, wenn kein Kartenbild da ist

- Findet die App für eine gescannte Karte kein Bild (keine Bildadresse oder keins lädt, z. B. bei ganz neuen Sets), wird automatisch das eigene Foto zum Kartenbild: zugeschnitten und gerade gezogen, bei Mappenfotos der Ausschnitt der Karte. Gilt für Einzel-Scan und Stapel. Mit „Wieder Katalogbild verwenden“ auf der Kartenseite kommt man zurück.

## Neu in 2.15.6: Stapel wartet nicht mehr unnötig

Rückmeldung: Der Einzel-Scan ging, der Stapel stand aber nur auf „Wartet“. Grund: Der Stapel nutzte nur die stärkeren Modelle (3.6/3.8 Flash), deren Tageslimit aufgebraucht war; der Einzel-Scan wich auf Flash-Lite aus.

- Sind die stärkeren Modelle für heute aufgebraucht, liest im Stapel jetzt auch Flash-Lite, statt bis morgen zu warten. Sicher bleibt es: Automatisch gespeichert wird nur, was Name und Nummer eindeutig trifft; alles andere steht unter „Bitte prüfen“.
- Ein Stapel, der aufs Tageslimit wartet, macht weiter, sobald man neue Fotos hinzufügt und wieder ein Modell frei ist.

## Neu in 2.15.5: Preis checken, ohne zu speichern

Wunsch: Karten von Freunden scannen, nur um den Preis zu sehen, ohne dass sie in der eigenen Sammlung landen.

- **Neuer Knopf „Preis checken“** auf der Startseite (neben „Karte scannen“). Er erkennt die Karte und zeigt Name, Set und Preis mit „Nur angesehen, nicht gespeichert“. Gespeichert wird nichts.
- **„In meine Sammlung“** übernimmt die Karte doch noch; „Falsche Karte?“ und „Nächste Karte prüfen“ wie gewohnt.
- **Mehrere Karten auf dem Foto** (z. B. die Mappe eines Freundes): Liste aller Karten mit Preis und Summe, unsichere Treffer markiert. „Alle in meine Sammlung“ schickt sie in den Stapel (mit allen Sicherheitsprüfungen).
- Läuft auch im Hintergrund (Hinweis „Name · Preis · Ansehen“). Beim Tageslimit wird im Preis-Modus nichts für morgen gemerkt.
- „Karte scannen“ und der Stapel speichern weiter wie bisher.

## Neu in 2.15.2: Fehlende Karten im Set

Wunsch eines Testers: Im Set sieht man nur die Karten, die man hat. Welche noch fehlt (z. B. das eine Pikachu), musste man von Hand suchen.

- **Set öffnen:** Alle Karten des Sets nach Nummer, die fehlenden ausgegraut mit „Fehlt“. Umschalter „Alle · Habe ich · Fehlt mir“.
- **Fehlende Karte antippen:** Preis, „Auf Cardmarket kaufen“, „Auf die Wunschliste“ und „Hab ich doch · hinzufügen“ (bleibt im Set).
- **Prozent:** In der Set-Liste und im Set steht jetzt auch der Fortschritt in Prozent.
- Quellen ohne Kosten: Pokémon über TCGdex, One Piece über optcgapi.com (eine Ausgabe je Nummer, normale vor Parallel), Yu-Gi-Oh! über YGOPRODeck (übliche Seltenheit je Set-Code). Die Liste wird pro Set eine Woche auf dem Gerät gemerkt (höchstens 12 Sets). Bei One Piece und Yu-Gi-Oh! zählt die geladene Liste als Set-Größe.

## Neu in 2.15.1: Hinweis, dass der Stapel weiterläuft

Rückmeldung: Beim Tippen auf „Scannen“ während eines Stapels schienen die Karten aus der Warteschlange zu verschwinden. Sie liefen weiter, waren aber nicht mehr zu sehen. Verlässt man jetzt den Stapel, während er noch arbeitet, sagt ein Hinweis „Der Stapel läuft im Hintergrund weiter“ mit „Öffnen“; dazu bleibt die Leiste unten („N Karten werden erkannt …“).

## Neu in 2.15.0: Weniger Anfragen, freundlicher Hinweis beim Tageslimit

- **Anfragen sparen:** Liegen mehrere Karten auf einem Foto, bekommen alle unsicheren Karten zusammen EINEN zweiten Blick (jede Karte als eigener, vergrößerter Ausschnitt in einer Anfrage) statt je einen eigenen. Eine Mappenseite braucht so meist nur noch 1 bis 2 Anfragen. Passt die Antwort nicht genau (nicht eine Karte je Bild), fragt die App wie bisher einzeln nach. Gespeichert wird weiter nur, was sicher passt.
- **Tageslimit freundlich:** „2 Fotos warten auf morgen. Die Gratis-Scans für heute sind verbraucht. Ab etwa 9:00 Uhr geht es von selbst weiter.“ mit „Karte selbst suchen“. Beim Einzel-Scan: „Foto wartet auf morgen“.
- **Wartende Fotos bleiben gespeichert** (neuer Speicherbereich `pending` in der Datenbank, Version 3) und werden beim nächsten Öffnen der App automatisch erkannt, sobald Google wieder Anfragen erlaubt. Die Leiste unten zeigt „N Fotos warten auf morgen“.

## Neu in 2.14.7: Kein Hängen mehr, Tageslimit erkennen, schärfere Fotos

Ursache für sehr lange Scans: Der kostenlose Gemini-Schlüssel erlaubt bei Gemini 3.6 Flash nur 20 Anfragen pro Tag. Danach wich die App auf 3.8 Flash aus, das oft überlastet ist; manche Anfragen bekamen gar keine Antwort, und die App wartete bis zu 150 Sekunden.

- **Nicht mehr hängen:** Antwortet ein Modell nicht (45 s bei einer Karte, 70 s bei einem Foto mit mehreren Karten), bricht die App ab und fragt sofort das nächste Modell.
- **Tageslimit erkennen:** Meldet Google das Tageslimit eines Modells, wird es bis zum Zurücksetzen übersprungen (gemerkt auf dem Gerät, neuer Schlüssel setzt es zurück). Sind alle aufgebraucht, sagt die App das sofort und klar; der Stapel hält an statt mehrfach zu warten.
- **Schärfere Fotos:** Das ganze Foto geht mit bis zu 2560 statt 1600 Pixeln an die KI. Bei einer Mappenseite ist die Kartennummer so meist schon beim ersten Mal lesbar (Test: 7 von 7 statt 4 von 7), der zweite Blick und damit Zeit und Anfragen fallen weg.

## Neu in 2.14.6: Scannen im Hintergrund

Wunsch: Beim Scannen nicht im Fenster warten müssen (wie beim Link-Import in Cultor Culina).

- **„Im Hintergrund weitermachen“** während die Karte erkannt wird. Auch das X (oder Zurück-Wischen) bricht den Scan nicht mehr ab, sondern schließt nur die Ansicht.
- **Kleine Leiste über der Menüleiste:** „Karte wird erkannt …“ bzw. „3 Karten werden erkannt …“; antippen öffnet den Scan wieder. Auch ein Stapel, der im Hintergrund läuft, erscheint dort.
- **Hinweis, wenn fertig:** „Glurak gespeichert · 3,20 €“ mit „Ansehen“. Braucht eine Karte Hilfe (Auswahl, nicht gefunden, Fehler), sagt es der Hinweis und die Leiste bleibt, bis man sie öffnet.
- Mehrere Scans hintereinander laufen gleichzeitig. Ein Foto mit mehreren Karten geht im Hintergrund in den Stapel („Stapel öffnen“).
- Die App muss dafür offen bleiben (das iPhone hält Web-Apps im Hintergrund an).

## Neu in 2.14.5: Mehrere Karten schneller erkennen

Rückmeldung: Eine ganze Sammelmappen-Seite mit 9 Karten zu scannen dauerte sehr lange, vor allem der Schritt danach, in dem jede Karte einzeln gesucht wird.

- **Drei Karten gleichzeitig:** Im Stapel werden bis zu drei Karten parallel erkannt und gesucht statt streng nacheinander. Die Prüfung jeder Karte bleibt genau gleich (automatisch gespeichert wird weiter nur, was sicher passt).
- **Schnellere Suche in der Kartendatenbank:** Die Namenssuchen in allen Sprachen laufen gleichzeitig statt nacheinander; ausgewertet wird in derselben Reihenfolge wie vorher.
- Gespeichert wird weiterhin nacheinander, damit doppelte Karten sicher als weiteres Exemplar zählen. Ist das kostenlose KI-Kontingent kurz aufgebraucht, wartet der Stapel wie bisher und macht dann weiter.

## Neu in 2.14.3: Yu-Gi-Oh!-Seltenheit sicher erkennen

Manche Set-Codes gibt es in mehreren Seltenheiten (z. B. PTDN-EN034 als Ultra Rare und Ultimate Rare). Bisher nahm die App immer nur eine davon.

- **Scan und Suche zeigen alle Seltenheiten** zu einem Set-Code, jede mit eigenem Preis. Gibt es mehrere, fragt die App nach („Welche ist es?“) statt einfach eine zu speichern. Im Stapel steht die Karte dann unter „Bitte prüfen“.
- **Seltenheit nachträglich ändern:** Auf der Kartenseite (Angaben → Seltenheit) und direkt nach dem Scan („Seltenheit: … Ändern“). Die Liste zeigt alle Seltenheiten zum Code mit Preis.
- **Richtiger Preis je Seltenheit:** Die Cardmarket-Version wird passend zur Seltenheit gewählt (Ultra Rare die günstigere, Ultimate Rare die teurere).

## Neu in 2.14.2: Schnäppchen-Bereich immer sichtbar

Auf der Startseite steht „Schnäppchen heute“ jetzt auch ohne Treffer, mit Hinweis und Weg zu den Einstellungen.

## Neu in 2.14.0: Schnäppchen-Alarm

- **Auffällige Angebote über alle Karten** (nicht nur die Wunschliste): Auf der Startseite steht „Schnäppchen heute“ mit den drei größten Ersparnissen, unter „Alle“ die ganze Liste. Ein Tipp öffnet die Karte direkt auf Cardmarket.
- **Was als Schnäppchen zählt:** Das günstigste Angebot („ab“) ist **seit gestern** deutlich gefallen und liegt weit unter dem üblichen Preis (Mittel aus Trend, 7- und 30-Tage-Schnitt), und dieser übliche Preis ist stabil. Karten, die seit Wochen billig drinstehen (meist beschädigt oder andere Sprache), fallen so heraus. Am 18.12. blieben bei „Normal“ 7 von rund 100.000 Karten (One Piece und Yu-Gi-Oh!).
- **Einstellungen** (Startseite → Schnäppchen, oder Einstellungen → Schnäppchen-Alarm): an/aus, Spiele, Mindestwert (5, 15, 50, 100 €), Strenge (Locker ab 25 %, Normal ab 35 %, Nur Krasses ab 50 % unter üblich), **Mindestzustand** und **Sprache**.
- **Zustand und Sprache:** Die kostenlose Preisliste von Cardmarket kennt keinen Zustand. Deshalb öffnet der Link Cardmarket schon gefiltert (`minCondition`, `language`), dort sieht man, ob das Angebot in der gewünschten Qualität da ist.
- **Woher die Daten kommen:** `tools/deals.mjs` läuft im täglichen Ablauf (`.github/workflows/sealed.yml`) vor `tools/singles.mjs`, lädt die Preislisten aller drei Spiele und vergleicht mit dem „ab“-Preis vom Vortag (über den GitHub-Cache `.deals-state`, beim ersten Lauf für One Piece und Yu-Gi-Oh! aus den alten `data/singles-*`-Dateien; Pokémon hat dann ab dem zweiten Tag Treffer). Ergebnis: `data/deals.json` (lockerste Stufe, ab 5 €, höchstens 400 Einträge). Kosten: keine. Schlägt der Schritt fehl, laufen die übrigen Preise trotzdem weiter.

## Neu in 2.6.3: Zur Seite wischen entfernt

- In der **Sammlung** (Karten und Sealed) eine Kachel nach links oder rechts wischen: Sie wird rot mit „Entfernen“ und fliegt beim Loslassen heraus. Bei mehreren Exemplaren nimmt der Wisch **eins weg** („−1“, z. B. ×2 → ×1), sonst die ganze Karte. Immer mit **„Rückgängig“** im Hinweis unten.
- Kurzes Wischen schnappt zurück, senkrecht scrollt wie gewohnt, Tippen öffnet die Karte wie bisher. Auf der Startseite und in anderen Listen bleibt Wischen Scrollen.
- Ein kleiner Tipp unter dem Raster erklärt es, bis man es einmal benutzt hat.

## Neu in 2.6.2: Sealed-Erkennung zuverlässiger

Rückmeldung: Von drei fotografierten Produkten wurde keins auf Anhieb gefunden; die Vorschläge hatten meist kein Bild und abgeschnittene Namen, so dass man nichts zuordnen konnte. Die Suche von Hand klappte besser.

- **Die KI wählt aus echten Katalog-Namen:** Nach dem Lesen der Verpackung stellt die App eine breite Vorauswahl aus dem Cardmarket-Katalog zusammen (passende Erweiterung, englischer und deutscher Name, dazu die neuesten Produkte derselben Art) und lässt die KI mit dem Foto daraus das passende Produkt heraussuchen. Dadurch passen auch deutsche Verpackungen und Produkte, die Cardmarket anders benennt. Eine Anfrage mehr pro Foto.
- **„Ist es das?“** zeigt den besten Treffer groß mit „Ja, das ist es“, darunter weitere Möglichkeiten. Ohne sicheren Treffer: „Nicht sicher gefunden“ mit Vorschlägen und „Selbst im Katalog suchen“ (vorbelegt mit Erweiterung und Art).
- **Lesbar:** Treffer stehen als Zeilen mit vollem Namen, Art und Preis (vorher drei abgeschnittene Kacheln nebeneinander), auch in der Suche.
- **Deutsche Erweiterungsnamen** (Reisegefährten, Prismatische Entwicklungen, Stellarkrone, Entwicklungen in Paldea …) werden in der Suche ins Englische übersetzt.

## Neu in 2.6.1: Wunschliste erst per Knopf

- Wer über „Karte auf die Wunschliste“ sucht und einen Treffer antippt, sieht die Karte zuerst als **Vorschau** (Bild, Set, Nummer, Preis). Auf die Wunschliste kommt sie erst mit **„Auf die Wunschliste“**; dort lässt sich gleich ein **Zielpreis** eintragen. „Zurück zu den Treffern“ führt ohne neue Suche zur Trefferliste zurück. Steht die Karte schon auf der Wunschliste, sagt die Vorschau das und bietet „Auf der Wunschliste ansehen“ an.

## Neu in 2.6.0: Sealed-Produkte

- **Versiegelte Produkte sammeln** – für alle drei Spiele: Booster, Displays (Booster-Boxen), Elite-Trainer-Boxen, Tins, Blister, Kollektionen und Decks. In der Sammlung gibt es dafür die Ansicht **Sealed** neben Karten und Sets.
- **Per Foto:** Verpackung fotografieren, die KI liest Produkt, Art, Sprache und Zustand (auch deutsche Namen wie „Top-Trainer-Box“), die App zeigt die passenden Einträge aus dem Katalog zur Auswahl. Das eigene Foto wird das Bild des Produkts. Erkennt der normale Scan keine Karte, bietet er „Ist ein Sealed-Produkt“ an.
- **Per Suche:** „Paldea Evolved Display“, „151 Top-Trainer-Box“ … mit Filter nach Art. Nicht im Katalog? „Ohne Katalog anlegen“.
- **Preise in Euro von Cardmarket**, einmal am Tag: Trend, „ab“, 7- und 30-Tage-Schnitt, Preisverlauf, Kurse. Gilt für das Produkt in allen Sprachen.
- **Eigener Wert:** Wer mag, trägt selbst einen Wert ein; der zählt dann statt des Cardmarket-Preises (praktisch bei Produkten ohne Preis).
- Anzahl, Kaufpreis und Gewinn, Zustand (versiegelt, Folie beschädigt, geöffnet), Alben und Vitrine wie bei Karten. Gleiches Produkt nochmal hinzugefügt: Die Anzahl steigt.
- Summen auf Startseite, in der Sammlung und im Profil zählen Sealed mit; in Karten-Ansicht, Sets und Doppelten bleiben sie außen vor.

**Woher die Daten kommen:** Eine GitHub Action (`.github/workflows/sealed.yml`, Skript `tools/sealed.mjs`) lädt jeden Morgen den Produktkatalog und die Preisliste, die Cardmarket allen Nutzern kostenlos zum Herunterladen anbietet (Pokémon, One Piece, Yu-Gi-Oh!), dazu die Produktbilder von TCGplayer über tcgcsv.com (zugeordnet über den Namen, nur geänderte Gruppen). Sie legt das Ergebnis als `data/sealed-<spiel>.json` neben die App. Die App lädt nur diese eigenen Dateien – ohne Konto, ohne Kosten, offline aus dem Zwischenspeicher. Direkt aus dem Browser ginge das nicht (die Quellen erlauben keinen Abruf von fremden Seiten). Auf Knopfdruck: GitHub → Actions → „Sealed-Preise aktualisieren“ → „Run workflow“.

## Neu in 2.5.0: Mehrere Karten auf einem Foto, sicherer erkennen

- **Mehrere Karten auf einmal:** Im Stapel und beim normalen Scannen dürfen mehrere Karten auf einem Foto liegen (am besten bis zu 9, mit etwas Abstand, auf ruhigem Untergrund, von oben). Die KI findet alle Karten und ihre Ecken; die App schneidet jede Karte aus dem Originalfoto in voller Auflösung aus, zieht sie gerade und sucht sie einzeln. Liegen beim normalen Scannen mehrere Karten auf dem Foto, geht es automatisch im Stapel weiter. Jede Karte steht dort mit ihrem eigenen Ausschnitt.
- **Nur sichere Treffer automatisch:** Bisher reichten eine passende Nummer und Kartenzahl, auch wenn der Name nicht passte. Las die KI die Nummer falsch, landete so irgendeine Karte aus dem Set in der Sammlung. Jetzt muss der Name passen. Im Stapel wird ohne Nachfrage nur gespeichert, wenn Name und Nummer passen und Kartenzahl und KP nicht widersprechen (Yu-Gi-Oh!: Set-Code gelesen; One Piece: Kartennummer gelesen und nur eine Version). Alles andere steht als **„Bitte prüfen“** da, mit dem eigenen Foto neben dem Treffer, „Stimmt“ speichert, „Andere“ zeigt die übrigen Treffer. Beim Beenden fragt die App, wenn noch Karten ungeprüft sind.
- **Zweiter Blick:** Passt eine Karte nicht sicher, schneidet die App sie aus und lässt die KI die vergrößerte Karte noch einmal lesen (eine Anfrage mehr, nur bei unsicheren Karten).
- **Genauer suchen (Pokémon):** Das aufgedruckte Set-Kürzel (z. B. PAL) wird mit dem Kürzel der Datenbank verglichen, wo es eins gibt. Statt der ersten 10 Sets mit passender Kartenzahl werden bis zu 30 geprüft und bis zu 24 Treffer bewertet.
- **Kostenloses Kontingent:** Der Stapel weicht bei „Kontingent aufgebraucht“ nicht mehr still auf Flash-Lite aus, das Karten schlechter liest. Er wartet (Google nennt meist die Wartezeit, sonst 40 Sekunden; Anzeige mit Restzeit) und macht mit demselben Modell weiter. Nach vier vergeblichen Versuchen hintereinander hält er an und bietet „Weiter versuchen“ an.

## Neu in 2.4.0: Willkommen

Beim ersten Öffnen führt eine kurze Tour durch die App (zum Durchtippen oder Wischen): Willkommen mit optionalem Namen für die Begrüßung, Karte fotografieren (Scannen, Stapel, Suchen), Sammlung (Spiele, Ansichten, Sortieren, Filter), Preise und Kurse, Profil und Einstellungen (wo Profil und Zahnrad sitzen, Hinweis auf die Sicherung). Zum Schluss als Pflichtschritt der **Gemini-Schlüssel** mit Anleitung, Link zu AI Studio und Prüfung; läuft Cultor Flora im selben Browser, lässt sich dessen Schlüssel übernehmen. „Später einrichten“ geht nur mit zweitem Tipp und Warnung. Die Tour erscheint, solange noch keine Karten oder kein Schlüssel da sind, und lässt sich unter Einstellungen → „Einführung ansehen“ jederzeit wieder öffnen.

## Neu in 2.3.0 (Aussehen)

- **Spielsymbole:** Jedes Spiel hat eine eigene Farbe und ein eigenes, selbst gezeichnetes Symbol (Pokémon: Blitz in Gelb, One Piece: Steuerrad in Rot, Yu-Gi-Oh!: Siegel in Lila). Offizielle Logos sind markenrechtlich geschützt und werden bewusst nicht verwendet.
- **Startseite:** Begrüßung mit Namen, Wertkarte mit Veränderung seit gestern (mit dem Auge ausblendbar), Kacheln für Scannen, Stapel und Suche, darunter „Neu bei Pokémon“, „Neu bei One Piece“ und „Neu bei Yu-Gi-Oh!“ getrennt und „Zuletzt bewegt“ mit größtem Gewinner und Verlierer.
- **Sammlung:** Spiele als Kacheln mit Symbol, Ansichten (Karten, Sets, Alben, Kurse, Wünsche) als Symbol-Leiste. Darüber Suche, **Sortieren** (Neueste, Älteste, Wert hoch/niedrig, A–Z, Set und Nummer, größter Anstieg) und **Filter** (Sprache, Seltenheit, Ausführung, Zustand, Preisspanne, nur Doppelte, mit Kaufpreis). Aktive Filter stehen als Chips darunter. Filter gelten je Spiel.
- **Sets:** Sortieren nach Erscheinung (neu oder alt zuerst), A–Z, Vollständigkeit, Wert oder zuletzt ergänzt; nach Erscheinung gruppiert unter der Serie (z. B. „Karmesin & Purpur“), mit Set-Logo, Jahr und Fortschrittsbalken. Filter nach Serie (Yu-Gi-Oh!: nach Jahr). Daten: Pokémon über TCGdex, Yu-Gi-Oh! über YGOPRODeck (Erscheinungsdatum und Set-Bild), One Piece über den Set-Code (Booster, Extra-Booster, Starter-Decks, Promos; kein Datum verfügbar). Einmal geladen und auf dem Gerät gemerkt.

## Neu in 2.2.0

- **Anzahl:** Auf der Kartenseite unter „Meine Karte“ die Anzahl der Exemplare einstellen. Wert und Kartenzahl rechnen mit, in der Sammlung steht „×2“ auf der Karte.
- **Doppelte:** In der Sammlung unter „Alle“ → „Doppelte“: Karten mit mehreren Exemplaren, wie viele zum Tauschen übrig sind, und Karten, die mehrmals einzeln eingetragen sind. „Zusammenführen“ macht daraus einen Eintrag (Alben, Vitrine, Kaufpreis und eigenes Bild werden übernommen). Scannt man eine Karte, die man schon hat, bietet die App „Als weiteres Exemplar zählen“ an.
- **Kaufpreis und Gewinn:** Kaufpreis pro Stück und Datum eintragen, die App zeigt Gewinn oder Verlust. Unter „Kurse“ steht oben „Seit dem Kauf“ für alle Karten mit Kaufpreis.
- **Zustand:** Die KI schätzt beim Scannen den Zustand nach der Cardmarket-Skala (Mint bis Poor) und nennt, was ihr auffällt. Er ist als „geschätzt“ markiert und lässt sich ändern. Grading (PSA usw.) gibt es noch nicht.
- **Wunschliste:** In der Sammlung der Reiter „Wünsche“. Karten suchen und vormerken, optional mit Zielpreis. Die Preise werden mit der Sammlung aktualisiert; fällt eine Karte unter den Zielpreis, meldet die App das nach dem Aktualisieren und auf der Startseite. „Hab ich jetzt“ übernimmt sie in die Sammlung. Nach einem Scan geht auch „Lieber auf die Wunschliste“.
- **Stapel:** „Mehrere Karten scannen“ auf der Startseite. Fotos nacheinander machen oder mehrere auf einmal auswählen; die App erkennt sie der Reihe nach im Hintergrund, speichert sie und zählt schon vorhandene Karten als weiteres Exemplar. Wo sie unsicher ist (z. B. One-Piece-Versionen), wählt man selbst (seit 2.5.0 auch mehrere Karten auf einem Foto, siehe oben).
- **Sicherungs-Erinnerung:** Auf der Startseite, wenn seit 14 Tagen keine Sicherung gemacht wurde und neue Karten dazugekommen sind. „Später“ blendet sie eine Woche aus.
- **Startbildschirm** mit Icon und Schriftzug wie bei Cultor Flora (hell und dunkel, auch als iOS-Startbilder).
- Vorbereitung für eine neue Webadresse: Antwortet die alte Adresse nicht mehr, aber `/cultor-tcg/` schon, zeigt die App oben „Sichern“ und „Öffnen“.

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

Wie bei Cultor Flora trägt jeder seinen eigenen kostenlosen Schlüssel ein (aistudio.google.com/apikey). Er bleibt auf dem Gerät. Läuft Cultor Flora im selben Browser unter schollini.github.io, bietet die App an, den Schlüssel von dort zu übernehmen.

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
