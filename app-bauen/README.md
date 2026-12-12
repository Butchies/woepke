# Wöpke-App bauen (Android-APK und iPhone)

Die Webseite ist bereits als **App installierbar** (PWA, Android und iPhone) – siehe Bereich „Die Wöpke-App“ auf der Startseite.
Dieses Projekt erzeugt zusätzlich eine echte **Android-APK** (Capacitor-Hülle, lädt die Seite vom Mini-PC).

## Android-APK (auf einem Windows-PC)
1. Android Studio installieren und einmal starten (bringt Java und das Android-SDK mit).
2. Umgebungsvariable `ANDROID_HOME` auf den SDK-Ordner setzen (meist `%LOCALAPPDATA%\Android\Sdk`).
3. `bauen.bat` doppelklicken, Serveradresse eintragen (z. B. `http://192.168.178.32:8080`).
4. Die APK landet in `..\public\downloads\woepke-test.apk` und erscheint als Download auf der Webseite.
Hinweis: Test-APK (Debug-Signatur). Auf dem Handy muss einmalig „Installation aus dieser Quelle“ erlaubt werden.

## iPhone / iPad
Eine iOS-App (IPA) lässt sich nur auf einem **Mac mit Xcode** und einem **Apple-Entwicklerkonto** bauen (`npx cap add ios`, dann `npx cap open ios`). Ohne das: Seite in Safari öffnen → Teilen → „Zum Home-Bildschirm“. Das funktioniert sofort.
