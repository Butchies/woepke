#!/bin/sh
# Woepke Portal: legt im vorhandenen HTTPS-Proxy (Apache der Website butchies-groove.duckdns.org)
# eine weitere verschluesselte Tuer an (Standard Port 8921), die zum Portal (Port 8090) weiterleitet.
# Alles Bestehende (Website, Media Center auf 8920) bleibt unveraendert. Bei Fehlern wird zurueckgesetzt.
set -u
P=${W_PROXY_DIR:-/mnt/HD/HD_a2/butchies-raucherstube/https-proxy}
CONF=$P/httpd-https.conf
INC=$P/woepke-portal.conf
HTTPD=${W_HTTPD:-/usr/local/apache2/bin/httpd}
PORT=${W_PORT:-8921}
TARGET=${W_TARGET:-8090}
say() { echo "[Woepke] $*"; }
[ -f "$CONF" ] || { say "FEHLER: $CONF nicht gefunden."; exit 1; }
[ -x "$HTTPD" ] || HTTPD=$(command -v httpd 2>/dev/null || echo "")
[ -n "$HTTPD" ] || { say "FEHLER: Apache (httpd) nicht gefunden."; exit 1; }
CERT=$(sed -n 's/^[[:space:]]*SSLCertificateFile[[:space:]]*"\{0,1\}\([^"]*\)"\{0,1\}.*/\1/p' "$CONF" | head -n1)
KEY=$(sed -n 's/^[[:space:]]*SSLCertificateKeyFile[[:space:]]*"\{0,1\}\([^"]*\)"\{0,1\}.*/\1/p' "$CONF" | head -n1)
NAME=$(sed -n 's/^ServerName[[:space:]]*\(.*\)/\1/p' "$CONF" | head -n1)
[ -n "$CERT" ] && [ -n "$KEY" ] || { say "FEHLER: Zertifikat in $CONF nicht gefunden."; exit 1; }
if grep -q "^Listen $PORT\$" "$CONF" "$P"/*.conf 2>/dev/null && [ ! -f "$INC" ]; then say "FEHLER: Port $PORT ist schon belegt."; exit 1; fi
cp -f "$CONF" "$CONF.before-woepke" 2>/dev/null
cat > "$INC.new" <<EOT
# Woepke Portal - Zugriff von unterwegs (angelegt von online-einschalten.sh)
Listen $PORT
<VirtualHost *:$PORT>
    ServerName $NAME
    SSLEngine on
    SSLCertificateFile "$CERT"
    SSLCertificateKeyFile "$KEY"
    SSLProtocol all -SSLv3 -TLSv1 -TLSv1.1
    ProxyRequests Off
    ProxyPreserveHost Off
    ProxyAddHeaders On
    RequestHeader set X-Forwarded-Proto "https"
    ProxyTimeout 120
    ProxyPass / http://127.0.0.1:$TARGET/
    ProxyPassReverse / http://127.0.0.1:$TARGET/
    Header always set Strict-Transport-Security "max-age=31536000"
    ErrorLog "$P/logs/woepke-error.log"
    CustomLog "$P/logs/woepke-access.log" common
</VirtualHost>
EOT
mv -f "$INC.new" "$INC"
grep -q "^Include $INC" "$CONF" || echo "Include $INC" >> "$CONF"
if ! "$HTTPD" -t -f "$CONF" >/tmp/woepke-proxy-test.txt 2>&1; then
  say "FEHLER in der Einstellung - alles wird zurueckgesetzt:"; cat /tmp/woepke-proxy-test.txt
  cp -f "$CONF.before-woepke" "$CONF"; rm -f "$INC"; exit 1
fi
if "$HTTPD" -f "$CONF" -k graceful >/dev/null 2>&1; then say "Proxy neu geladen."; else say "Proxy-Neustart fehlgeschlagen: sh $P/start-https.sh ausfuehren."; fi
sleep 2
if (netstat -tln 2>/dev/null || ss -tln 2>/dev/null) | grep -q ":$PORT "; then
  say "Port $PORT ist offen. Adresse: https://$NAME:$PORT"
  say "Jetzt im Router eine Portfreigabe fuer TCP $PORT auf das NAS einrichten (Fritzbox und Hub)."
else
  say "Port $PORT noch nicht offen. Bitte: sh $P/start-https.sh"
fi
