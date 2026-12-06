#!/bin/sh
set -eu

fail() { printf '%s\n' "$*" >&2; exit 1; }
[ "$(id -u)" -eq 0 ] || fail 'Run: sudo sh deploy/alt/install.sh zubov-aa'
af_user=${1:-zubov-aa}
case "$af_user" in ''|root|*[!a-zA-Z0-9_-]*) fail 'Provide a non-root service account';; esac
id "$af_user" >/dev/null 2>&1 || fail "Account not found: $af_user"
af_group=$(id -gn "$af_user")
af_source=$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd)
af_server="$af_source/server"
[ -f "$af_server/index.js" ] || af_server="$af_source/src/server"
[ -f "$af_source/build/index.html" ] || fail 'Build missing. Run npm ci and npm run build first, or unpack the deployment archive.'
[ -f "$af_server/package-lock.json" ] || fail 'PDF runtime package missing. Use the current project version.'
for af_command in node nginx systemctl runuser; do
  command -v "$af_command" >/dev/null 2>&1 || fail "Missing command: $af_command"
done
af_node=/usr/bin/node
[ -x "$af_node" ] || fail 'Install the system Node.js package (/usr/bin/node)'
"$af_node" -e 'const [major,minor]=process.versions.node.split(".").map(Number); process.exit(major<22||(major===22&&minor<12)?1:0)' || fail 'Node.js 22.12+ is required'
for af_config in /etc/nginx/sites-available.d/af.conf /etc/systemd/system/af-pdf.service; do
  if [ -e "$af_config" ] && ! grep -q 'Managed for the Africa dashboard' "$af_config"; then
    fail "Existing unmanaged configuration: $af_config"
  fi
done
[ ! -e /srv/af/current ] || [ -L /srv/af/current ] || fail '/srv/af/current exists and is not a managed symlink'
if [ -L /etc/nginx/sites-enabled.d/af.conf ]; then
  [ "$(readlink -f /etc/nginx/sites-enabled.d/af.conf)" = /etc/nginx/sites-available.d/af.conf ] || fail 'An unmanaged enabled af.conf exists'
elif [ -e /etc/nginx/sites-enabled.d/af.conf ]; then
  fail 'An unmanaged enabled af.conf exists'
fi

install -d -m 0755 /srv/af/releases
af_release=$(mktemp -d /srv/af/releases/release.XXXXXXXX)
chmod 0755 "$af_release"
install -d -m 0755 "$af_release/build" "$af_release/server"
cp -R "$af_source/build/." "$af_release/build/"
for af_file in index.js exportPdf.js check.js verify-runtime.js package.json package-lock.json; do
  install -m 0644 "$af_server/$af_file" "$af_release/server/$af_file"
done
if [ -d "$af_server/node_modules/puppeteer-core" ]; then
  cp -R "$af_server/node_modules" "$af_release/server/"
fi
find "$af_release/build" -type d -exec chmod 0755 {} +
find "$af_release/build" -type f -exec chmod 0644 {} +
chown -R "$af_user:$af_group" "$af_release/server"
if [ -d "$af_release/server/node_modules/puppeteer-core" ]; then
  runuser -u "$af_user" -- "$af_node" "$af_release/server/verify-runtime.js"
else
  command -v npm >/dev/null 2>&1 || fail 'Missing command: npm'
  runuser -u "$af_user" -- sh -c 'cd "$1" && npm ci --omit=dev' sh "$af_release/server"
fi
# Validate the actual browser before activating the new release.
runuser -u "$af_user" -- "$af_node" "$af_release/server/check.js"

install -d -m 0755 /etc/nginx/sites-available.d /etc/nginx/sites-enabled.d
install -m 0644 "$af_source/deploy/alt/nginx-af.conf" /etc/nginx/sites-available.d/af.conf
sed "s/__AF_USER__/$af_user/g" "$af_source/deploy/alt/af-pdf.service" > /etc/systemd/system/af-pdf.service
chmod 0644 /etc/systemd/system/af-pdf.service
if [ ! -L /etc/nginx/sites-enabled.d/af.conf ]; then
  [ ! -e /etc/nginx/sites-enabled.d/af.conf ] || fail 'An unmanaged enabled af.conf exists'
  ln -s /etc/nginx/sites-available.d/af.conf /etc/nginx/sites-enabled.d/af.conf
fi
nginx -t
ln -s "$af_release" "/srv/af/.current-$$"
mv -Tf "/srv/af/.current-$$" /srv/af/current
systemctl daemon-reload
systemctl enable af-pdf nginx
systemctl restart af-pdf
"$af_node" -e '
(async () => {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    try {
      const response = await fetch("http://127.0.0.1:3002/healthz", { signal: AbortSignal.timeout(1000) });
      if (response.ok && (await response.json()).status === "ok") return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  throw new Error("PDF service health check failed. Check journalctl -u af-pdf -n 50.");
})().catch(error => { console.error(error.message); process.exitCode = 1; });
'
systemctl is-active --quiet af-pdf || fail 'PDF service stopped. Check journalctl -u af-pdf -n 50.'
systemctl start nginx
systemctl reload nginx
printf '\n%s\n' 'Installed: http://10.100.33.21/' "Release: $af_release"
printf '%s\n' 'Diagnostics: systemctl status af-pdf nginx; journalctl -u af-pdf -n 50 --no-pager'
