# Mein Ausbildungsplatz: Anleitung

Eine kostenlose Handy-App für die Suche nach einer Büro-Ausbildung.
Lebenslauf, Zeugnisse und Bewerbungen bleiben **nur auf dem Handy**. Online liegen nur die öffentlichen Stellenanzeigen.

---

## Teil A: Einmal einrichten (Kimberly, am MacBook)

### 1. Wohnort
Ist schon eingetragen: 41352 Korschenbroich, 25 km Umkreis (Datei `config.json`).

### 2. Auf GitHub hochladen (GitHub Desktop)
1. GitHub Desktop öffnen.
2. Oben links **File → Add Local Repository** → Ordner `~/Projekte/ausbildung-finder` wählen.
3. **Publish repository** klicken.
4. Den Haken bei **„Keep this code private“ entfernen** (kostenloses GitHub Pages geht nur öffentlich; Ort und Stellenliste sind dann sichtbar, sonst nichts Persönliches).
5. **Publish repository** bestätigen.

### 3. App online schalten (GitHub Pages)
1. Im Browser das Repository auf github.com öffnen.
2. **Settings → Pages**.
3. Bei „Branch“ **main** und **/ (root)** wählen → **Save**.
4. Nach 1 bis 2 Minuten steht oben der Link, z. B. `https://DEINNAME.github.io/ausbildung-finder/`.

### 4. Morgensuche anschalten
1. Im Repository oben auf **Actions** klicken.
2. Falls gefragt: **„I understand my workflows, go ahead and enable them“**.
3. Links **Morgensuche** → rechts **Run workflow** → grüner Knopf.
4. Nach ca. 1 Minute ist die erste Stellenliste da. Ab jetzt läuft die Suche jeden Morgen von allein.

### 5. Mehr Portale (StepStone, Indeed und Co.), kostenlos, empfohlen
Diese zwei Dienste sammeln Stellen von vielen Portalen und Firmenseiten ein:

**Adzuna**
1. https://developer.adzuna.com öffnen → **Register**.
2. Konto anlegen (Passwort selbst eintippen).
3. Unter **Dashboard / API Access Details** stehen **Application ID** und **Application Key**.

**Jooble**
1. https://jooble.org/api/about öffnen → Formular ausfüllen.
2. Der Schlüssel kommt per E-Mail.

**Schlüssel bei GitHub hinterlegen** (bleiben geheim, niemand sieht sie):
1. Repository → **Settings → Secrets and variables → Actions → New repository secret**.
2. Drei Einträge anlegen:
   - Name `ADZUNA_APP_ID`, Wert = Application ID
   - Name `ADZUNA_APP_KEY`, Wert = Application Key
   - Name `JOOBLE_KEY`, Wert = Jooble-Schlüssel
3. Unter **Actions → Morgensuche → Run workflow** einmal neu starten.

---

## Teil B: Auf dem Handy der Schwester

### iPhone
1. Den Link in **Safari** öffnen (nicht Chrome).
2. Unten auf **Teilen** (Viereck mit Pfeil) → **Zum Home-Bildschirm**.
3. Jetzt ist die App wie jede andere auf dem Startbildschirm.

### Android
1. Link in **Chrome** öffnen → Menü (⋮) → **App installieren**.

### Erste Schritte in der App
1. Oben rechts ⚙︎: Vor- und Nachname und Wohnort eintragen.
2. **Unterlagen** → großes grünes **+**: Lebenslauf, Anschreiben, Zeugnisse, Bescheinigungen auf einmal hochladen. Die KI erkennt, benennt und sortiert alles. Das Anschreiben wird automatisch die Vorlage.
3. **Lebenslauf von der KI prüfen lassen** antippen und die Tipps einmal in der Lebenslauf-Datei umsetzen.
4. KI einschalten (einmalig, macht Kimberly):
   - Am Computer https://aistudio.google.com/apikey öffnen, mit einem Google-Konto anmelden.
   - **API-Schlüssel erstellen** und kopieren.
   - Diesen Link zusammensetzen: App-Adresse + `#ki=` + Schlüssel, z. B. `https://NAME.github.io/ausbildungsplatz-suche/#ki=AIza...`
   - Den Link Maya schicken (z. B. per WhatsApp an sie selbst) und **einmal auf ihrem Handy in der App öffnen**. Es erscheint „KI ist eingerichtet ✓“.
   - Ab jetzt schreibt die App bei jeder Stelle das Anschreiben von selbst passend, sortiert hochgeladene Unterlagen und prüft den Lebenslauf.

### Jeden Tag
1. App öffnen. **Neu** zeigt die Stellen. Orange leuchtend = heute neu.
2. **+** = gefällt mir, **−** = weg damit.
3. **Meine** → **Bewerbung fertig machen**:
   - Anschreiben ist schon mit Firma und Beruf ausgefüllt. **✨ KI** passt es zusätzlich an die Stelle an.
   - E-Mail der Firma eintragen (steht in der Anzeige).
   - **Bewerbungsmappe erstellen und senden**: Eine PDF mit Anschreiben, Lebenslauf und Zeugnissen entsteht. Im Teilen-Menü **Mail** wählen, bei „An“ einfügen, senden.
4. **Ich habe abgeschickt** antippen. Die Stelle steht dann auf „Beworben, warte“. Nach 14 Tagen ohne Antwort erinnert die App ans Nachfragen.
5. Kommt eine Antwort: **Status ändern** → Einladung, Zusage oder Absage.
6. **Portale**: Mit einem Tipp die fertige Suche auf allen anderen Seiten öffnen. Was dort gefällt, unter **Meine → Stelle von woanders eintragen** speichern.

**Tipp:** Ab und zu bei ⚙︎ **Sicherung speichern** antippen, vor allem vor einem Handywechsel.

---

## Für später (Technik)
- Suchbegriffe, Ausschluss-Wörter und Zeitraum: `config.json`
- Suchskript: `scripts/fetch-jobs.mjs`, Zeitplan: `.github/workflows/morgensuche.yml`
- Die App selbst: `index.html`, `app.js`, `style.css`
