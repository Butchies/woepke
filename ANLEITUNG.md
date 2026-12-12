# Wöpke Catering Portal

Webseite, Online-Vorbestellung, Admin-Bereich und Ausgabe-Terminal in einem Programm. Es braucht nur Node.js (22.13 oder neuer), keine weiteren Pakete, keine Internetverbindung zum Betrieb.

## Start (Windows)
1. Node.js (LTS, mindestens 22.13) von https://nodejs.org installieren.
2. Diesen Ordner entpacken, z. B. nach `C:\woepke-portal`.
3. `start.bat` doppelklicken. Das Fenster offen lassen.
4. Browser: `http://localhost:8080` (Webseite), `/admin` (Admin), `/ausgabe` (Terminal fürs iPad).

Test-Zugang: Name `0000`, Passwort `0000`. Demo-Kunden: `demo1@example.org` bis `demo5@example.org`, Passwort `demo`.

## Ordner
- `server.js` Server und Schnittstellen
- `lib/` Datenbank und Hilfen
- `public/` Webseite, Admin, Terminal, Schriften
- `data/` entsteht beim ersten Start: Datenbank `woepke.db` und Fotos in `uploads/`. **Diesen Ordner sichern.**

## Weiteres
Alle Anleitungen (Heimnetz, iPad, Internet über Tunnel, NFC-Leser, Live-Betrieb, Datenschutz) stehen im Admin-Bereich unter „Anleitungen“.
Optionen per Umgebungsvariable: `PORT` (Standard 8080), `HOST`, `WOEPKE_DATA` (anderer Datenordner).

## Lizenzen
Schriften (SIL OFL) in `public/fonts`, `jsQR` (Apache-2.0) und `qrcode-generator` (MIT) in `public/vendor`.
