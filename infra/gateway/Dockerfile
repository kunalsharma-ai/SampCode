# samp-intel-ai gateway: the one public entry point of the compose stack (ADR 0045). Plain HTTP on
# port 80 inside the compose networks; the proxy on the external publicweb network terminates HTTPS.
# The domains come from environment/samp-intel-ai.env and are filled into the template at start.
FROM nginx:1.31-alpine
RUN rm -f /etc/nginx/conf.d/default.conf
COPY gateway/templates/ /etc/nginx/templates/
COPY gateway/require-domains.sh /docker-entrypoint.d/05-require-domains.sh
RUN chmod 755 /docker-entrypoint.d/05-require-domains.sh
EXPOSE 80
HEALTHCHECK --interval=10s --timeout=3s --retries=6 CMD wget -q -O /dev/null http://127.0.0.1/healthz || exit 1
