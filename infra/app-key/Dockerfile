# Writes SampCode's master key (SECRETS_KEY) once into the appkey volume, then exits (ADR 0043).
FROM alpine:3.25.1
COPY app-key/make-key.sh /usr/local/bin/make-key.sh
RUN chmod 755 /usr/local/bin/make-key.sh
CMD ["/usr/local/bin/make-key.sh"]
