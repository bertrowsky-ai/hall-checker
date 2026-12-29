# Copy-Paste-Prompt für eine neue Session

Kopiere den Text zwischen den Markierungen in eine neue Copilot-Session. Passe nur **Zeitraum** und **Räume** an, wenn nötig.

---

Bitte aktualisiere die Verfügbarkeitsdatei für den Termin-Finder.

Projektordner: `C:\Users\bsabrows\OneDrive\Boxing\App`

Gewünschter Zeitraum: **2027-01 bis 2027-12**  
Gewünschte Raum-IDs: **16,17,18,19,20,22**  
Zieldatei: `C:\Users\bsabrows\OneDrive\Boxing\App\availability.json`

Führe diese Schritte aus:

1. Lies im Projektordner `README.md` und diese Datei (`UPDATE-JSON-PROMPT.md`).
2. Führe im Projektordner aus:

```powershell
& 'C:\Users\bsabrows\OneDrive\Boxing\App\scripts\update-availability.ps1' -From 2027-01 -To 2027-12 -Rooms 16,17,18,19,20,22 -Out 'C:\Users\bsabrows\OneDrive\Boxing\App\availability.json'
```

3. Prüfe, dass `availability.json` existiert und `format` = `availability/v1` ist.
4. Führe die Tests aus und baue die App neu:

```powershell
$node = Get-ChildItem 'C:\Users\bsabrows\.copilot\session-state' -Recurse -Filter node.exe -File -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1 -ExpandProperty FullName
& $node --test 'C:\Users\bsabrows\OneDrive\Boxing\App\test\scheduling.test.js'
& $node 'C:\Users\bsabrows\OneDrive\Boxing\App\build.js'
```

5. Berichte kurz: Anzahl Monate, Räume, Slots und Warnungen.

**Sicherheitsregeln – unbedingt einhalten:**

- Unter keinen Umständen darf eine Reservierungsanfrage gesendet werden.
- Es dürfen keine weiterführenden Buchungsschritte aufgerufen werden.
- Es dürfen nur die Belegungskalender gelesen werden. Erlaubt sind ausschließlich Calendar-Navigationen über `ddlYearSelection` / `ddlMonthSelection` und das Auslesen der HTML-Antwort.
- Keine Kontakt-, Zahlungs- oder anderen Formularfelder ausfüllen oder absenden.
- Keine Browser-Erweiterung installieren und keine CORS-/Sicherheitsgrenzen umgehen.

---
