#!/bin/sh
# Hook de Certbot (--deploy-hook): se ejecuta tras emitir o RENOVAR el certificado.
# Nginx corre sin root (uid 101) y no puede leer /etc/letsencrypt (privkey 0600 root),
# así que se copia el par actual a un volumen dedicado con dueño 101.
set -eu

ORIGEN="${RENEWED_LINEAGE:?RENEWED_LINEAGE no definido (ejecute como --deploy-hook)}"
DESTINO=/certs-nginx

install -m 0644 -o 101 -g 101 "$ORIGEN/fullchain.pem" "$DESTINO/fullchain.pem.tmp"
install -m 0600 -o 101 -g 101 "$ORIGEN/privkey.pem"   "$DESTINO/privkey.pem.tmp"
mv -f "$DESTINO/fullchain.pem.tmp" "$DESTINO/fullchain.pem"
mv -f "$DESTINO/privkey.pem.tmp"   "$DESTINO/privkey.pem"
echo "copiar-certificados: certificado copiado a $DESTINO (recargue Nginx para aplicarlo)."
