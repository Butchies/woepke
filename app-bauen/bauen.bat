@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
echo ============================================
echo  Woepke-App bauen (Android-APK, Test)
echo ============================================
where node >nul 2>nul || (echo Node.js fehlt. Bitte von nodejs.org installieren. & pause & exit /b 1)
where java >nul 2>nul || (echo Java (JDK 17 oder neuer) fehlt. Am einfachsten: Android Studio installieren, das bringt Java mit. & pause & exit /b 1)
if "%ANDROID_HOME%"=="" if "%ANDROID_SDK_ROOT%"=="" (echo Android SDK nicht gefunden. Android Studio installieren und einmal starten, dann Variable ANDROID_HOME auf den SDK-Ordner setzen ^(meist %LOCALAPPDATA%\Android\Sdk^). & pause & exit /b 1)
set /p URL=Adresse des Servers, z. B. http://192.168.178.32:8080 :
if "%URL%"=="" set URL=http://192.168.178.32:8080
> capacitor.config.json echo {"appId":"de.woepke.kantine","appName":"Wöpke Kantine","webDir":"www","server":{"url":"%URL%","cleartext":true},"android":{"allowMixedContent":true}}
call npm install --no-audit --no-fund || goto :err
if not exist android call npx cap add android || goto :err
call npx cap sync android || goto :err
pushd android
call gradlew.bat assembleDebug || (popd & goto :err)
popd
if not exist ..\public\downloads mkdir ..\public\downloads
copy /y android\app\build\outputs\apk\debug\app-debug.apk ..\public\downloads\woepke-test.apk >nul
echo.
echo FERTIG: Die APK liegt jetzt unter public\downloads\woepke-test.apk
echo Sie erscheint automatisch als Download auf der Webseite.
pause & exit /b 0
:err
echo Es ist ein Fehler aufgetreten. Meldung oben lesen.
pause & exit /b 1
