# Termin-Finder

Eigenständige HTML-Anwendung zum Finden wiederkehrender Termine – lokal nutzbar und statisch auf GitHub Pages.

## Starten

**Gehostet:** https://bertrowsky-ai.github.io/hall-checker/ lädt `annotations.json` und `availability.bin` automatisch. `availability.json` bleibt als Fallback und für den manuellen Import erhalten. Die erste Seite zeigt den Zeitraum und den Stand der geladenen Daten. Ein eigener Import ist nur optional unter **„Optional: andere Daten verwenden“** nötig.

**Lokal:**

1. `index.html`, `annotations.json` und `availability.json` in denselben Ordner legen.
2. `index.html` per Doppelklick in einem modernen Browser öffnen. Weil der Browser lokale Dateien nicht automatisch lädt, die Raumbezeichnungen über den optionalen Bereich aus `annotations.json` auswählen. Die Raumauswahl bleibt deaktiviert, bis Bezeichnungen geladen sind.
3. Den optionalen Bereich **„Andere Daten verwenden“** öffnen und die Datei `availability.json` (oder eine gehostete Binärdatei) auswählen.
4. Bei Bedarf im Reiter **„Kalender“** prüfen, welche Tage/Slots tatsächlich importiert wurden.
5. Suche konfigurieren und **„Suche starten“** klicken.

Lokal ist kein Server, kein Konto, kein Cloud-Dienst und keine Browser-Erweiterung nötig. Die Dateien können in einem OneDrive-Ordner liegen und auf einen anderen Rechner kopiert werden.

## Raumbezeichnungen

`annotations.json` enthält die sichtbaren Bezeichnungen für die Raum-IDs. Die Anwendung, `availability.json` und `availability.bin` enthalten keine fest eingebauten Raumnamen. Ohne geladene Bezeichnungen bleibt die Raumauswahl deaktiviert; bei unbekannten IDs werden neutrale Platzhalter wie „Raum 16“ angezeigt.

Mit `node scripts\update-annotations.js` werden die Bezeichnungen automatisch aus der Raumauswahl gelesen und gespeichert. Die IDs 15 und 19 behalten bewusst die festgelegten Anzeigenamen; alle anderen IDs übernehmen den aktuellen Namen der Quelle.

## Verfügbarkeitsdaten aktualisieren

Die JSON-Datei enthält die gelesenen Belegungskalender. Sie kann lokal mit `scripts/update-availability.js` erzeugt werden:

```powershell
$node='C:\Users\bsabrows\.copilot\session-state\82671863-e92c-43fb-be6d-a7b0190e6275\tools\node-v22.14.0-win-x64\node.exe'
& $node scripts\update-availability.js --from 2026-10 --to 2027-01 --rooms 16,17,18,19,20,22
```

In einer neuen Copilot-Session kann stattdessen der Text aus `UPDATE-JSON-PROMPT.md` eingefügt werden. Der Prompt enthält Zeitraum, Räume und Sicherheitsregeln.

Das Skript führt ausschließlich Kalender-Navigationen über die Jahr/Monat-Auswahl aus. Es werden **nie** Reservierungen abgeschickt und keine weiterführenden Buchungsschritte aufgerufen. Jeder Raum wird einzeln abgefragt: Bei mehreren ausgewählten Räumen fasst die Kalenderansicht gleiche Status in einem Tooltip zusammen, wodurch nicht genannte Räume fälschlich als frei erscheinen können.

Die Datei wird im kompakten Format `availability/v2` gespeichert: Status pro Raum und Tag als 33 Zeichen lange Zeile (`a` frei, `o` belegt, `p` teilweise, `u` ungeprüft), ohne sich wiederholende Slot-Objekte. Zusätzlich schreibt das Skript `availability.bin` (`HCA1`, Version 1): Zwei Bits pro 30-Minuten-Slot, direkt in den Suchindex dekodiert. Der Stand liegt bei rund 39 KB statt 99 KB und vermeidet das Aufblähen auf über 84.000 Slot-Objekte. Gehostet lädt die App zuerst die Binärdatei und fällt bei Bedarf auf JSON zurück. Ältere `availability/v1`-Dateien können weiterhin manuell importiert werden.

Nicht interpretierbare Zellen werden als **ungeprüft** gespeichert, nie als frei. Die Daten liegen nur in der laufenden App-Sitzung; es werden keine großen Availability-Daten in `localStorage` geschrieben.

## GitHub Pages

GitHub Pages liefert den Ordner `docs/` aus: `docs/index.html`, `docs/annotations.json`, `docs/availability.json` und `docs/availability.bin`. Bei jedem Push auf `main` veröffentlicht Pages automatisch die neue Version.

Der Workflow `.github/workflows/update-pages.yml` läuft täglich um 04:17 UTC und bei manueller Auslösung. Er aktualisiert `annotations.json` und beide Verfügbarkeitsdateien, baut `index.html`, kopiert alle vier Dateien nach `docs/` und committet Änderungen mit dem eingebauten `GITHUB_TOKEN`. Es werden keine Reservierungen abgeschickt.

Für die Raumbezeichnungen gibt es bewusst nur `annotations.json`; eine binaries Variante `annotations.bin` existiert nicht und wird vom täglichen Trigger auch nicht erwartet. Der Trigger aktualisiert genau die Datei, die die App zur Laufzeit lädt.

Manuell aktualisieren:

```powershell
& $node build.js
Copy-Item index.html docs\index.html -Force
Copy-Item annotations.json docs\annotations.json -Force
Copy-Item availability.json docs\availability.json -Force
Copy-Item availability.bin docs\availability.bin -Force
git add .
git commit -m "chore: refresh data"
git push
```

## Demo-Modus

„Demo-Modus (synthetische Daten)“ erzeugt sichtbar gekennzeichnete Beispieldaten. Damit lassen sich Suche, Ergebnisse und Editor ohne echte Daten testen.

## Kalender-Prüfansicht

Der Reiter **„Kalender“** zeigt die importierten Daten als Monatsübersicht. Ein Klick auf einen Tag öffnet eine Timeline mit zusammenhängenden Farbbalken und einer Textliste der Zeiträume. Grün = bestätigt frei, Rot = belegt, Orange = teilweise belegt, Grau = ungeprüft. **Ungeprüft** heißt: Für das 30-Minuten-Fenster liegen keine verlässlichen importierten Daten vor; es wird nie als frei gewertet. Die Sammelansicht fasst alle Räume zusammen; die Raum-Zeilen stammen aus separaten, raumweisen Abfragen. Der Suchzeitraum wird blau umrandet; Tage ohne importierte Daten bleiben „keine Daten“. Beim Import wird das Enddatum auf den verfügbaren Datenzeitraum begrenzt.

Die Raum-Zeilen sind daher die maßgebliche Ansicht. Die Sammelansicht kann abweichen, weil die Kalenderansicht bei mehreren aktiven Räumen gleiche Status nur einmal als Beispiel anzeigt.

## Suche und Ergebnisse

- Räume, Wochentage, Zeitfenster, Dauer, Rhythmus und harte Vorgaben festlegen. Standardmäßig sind Mo–Do sowie die ersten drei aus `annotations.json` bekannten Räume aktiv.
- Bei mehreren erlaubten Wochentagen sucht die Anwendung **einen** Termin pro Woche und zeigt die Alternativen für dieselbe Woche im Terminplan.
- „Teilweise belegt“ gilt standardmäßig als belegt. Über „Weitere Optionen → Teilweise belegt zulassen“ kann es bewusst erlaubt werden.
- „Suche starten“ erzeugt rangierte Vorschläge mit einer kompakten Zusammenfassung (Raum, Tage, Startzeiten inkl. Häufigkeit und Dauer), einer Terminübersicht, Konflikten und Erklärung.
- Vorschläge auswählen, im Terminplan pro Termin eine bestätigt freie Alternative wählen und bis zu drei Vorschläge vergleichen.

## Reservierung

Es wird **niemals** automatisch eine Anfrage gesendet. Es gibt keinen Absende-Button und es werden keine weiterführenden Buchungsschritte aufgerufen. Die Anwendung erzeugt nur eine kopierbare Zusammenfassung.

## Entwicklung / Tests

```powershell
$node='C:\Users\bsabrows\.copilot\session-state\82671863-e92c-43fb-be6d-a7b0190e6275\tools\node-v22.14.0-win-x64\node.exe'
& $node --test test\scheduling.test.js
& $node build.js
```

## Bekannte Grenzen

- Ein direktes `fetch()` der Quelldaten ist wegen fehlender CORS-Header nicht möglich; aus `file://` ist auch das Laden der lokalen Daten ohne Dateiauswahl blockiert. Auf der gehosteten Pages-Site werden die mitdeployte Binärdatei und die Raumbezeichnungen automatisch geladen.
- Keine integrierten Feiertags-/Ferienkalender; Tage können manuell ausgeschlossen werden.
- 30-Minuten-Auflösung der importierten Daten; alle Zeitfelder sind Dropdowns mit 30-Minuten-Schritten.
- Die gehosteten Daten werden durch den täglichen GitHub-Actions-Workflow aktualisiert; die Automatisierung sendet keine Reservierungen.
