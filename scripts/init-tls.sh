#!/usr/bin/env bash
# First-time TLS for the production stack. Run once on the server, after
# `.env` is filled in and BEFORE `docker compose up -d`.
#
#   ./scripts/init-tls.sh
#
# Why a placeholder: nginx refuses to start if the certificate files named in
# its config do not exist, and certbot's webroot challenge needs nginx to be
# answering on port 80. So:
#   1. create a self-signed certificate at the real path (valid 1 day)
#   2. start nginx (HTTP challenge + HTTPS with the placeholder)
#   3. ask Let's Encrypt for the real certificate via the webroot challenge
#   4. reload nginx — it now serves the real certificate
# From then on the certbot container renews it twice a day and nginx reloads
# every 6 hours.
#
# Requires: DOMAIN and LETSENCRYPT_EMAIL in .env; DNS A record for DOMAIN
# pointing at this host; inbound 80 and 443 open in the security group.
set -euo pipefail
. "$(dirname "$0")/lib.sh"

[ -f "$ENV_FILE" ] || { echo "init-tls: $ENV_FILE not found"; exit 1; }
DOMAIN="$(grep -E '^DOMAIN=' "$ENV_FILE" | cut -d= -f2- || true)"
EMAIL="$(grep -E '^LETSENCRYPT_EMAIL=' "$ENV_FILE" | cut -d= -f2- || true)"
[ -n "$DOMAIN" ] || { echo "init-tls: DOMAIN is empty in .env"; exit 1; }
[ -n "$EMAIL" ] || { echo "init-tls: LETSENCRYPT_EMAIL is empty in .env"; exit 1; }

echo "init-tls: placeholder certificate for $DOMAIN"
compose run --rm --entrypoint sh certbot -c "
  set -e
  mkdir -p /etc/letsencrypt/live/$DOMAIN
  if [ ! -s /etc/letsencrypt/live/$DOMAIN/fullchain.pem ]; then
    openssl req -x509 -nodes -newkey rsa:2048 -days 1 \
      -keyout /etc/letsencrypt/live/$DOMAIN/privkey.pem \
      -out /etc/letsencrypt/live/$DOMAIN/fullchain.pem \
      -subj '/CN=localhost' 2>/dev/null
    echo 'placeholder certificate created'
  else
    echo 'certificate already present, leaving it alone'
  fi
"

echo "init-tls: starting nginx (and the api it proxies)"
compose up -d nginx

echo "init-tls: waiting for nginx on port 80"
for i in $(seq 1 30); do
  if curl -fsS -o /dev/null "http://127.0.0.1/.well-known/acme-challenge/" 2>/dev/null || curl -sS -o /dev/null "http://127.0.0.1/" 2>/dev/null; then break; fi
  sleep 2
done

if compose run --rm --entrypoint sh certbot -c "test -s /etc/letsencrypt/live/$DOMAIN/fullchain.pem && openssl x509 -in /etc/letsencrypt/live/$DOMAIN/fullchain.pem -noout -issuer" | grep -q "Let's Encrypt"; then
  echo "init-tls: a Let's Encrypt certificate is already installed"
else
  echo "init-tls: requesting the Let's Encrypt certificate for $DOMAIN"
  compose run --rm certbot certonly --webroot -w /var/www/certbot \
    --email "$EMAIL" --agree-tos --no-eff-email \
    --cert-name "$DOMAIN" -d "$DOMAIN" --non-interactive
fi

compose exec nginx nginx -s reload
echo "init-tls: done. Check: curl -sS https://$DOMAIN/health"
