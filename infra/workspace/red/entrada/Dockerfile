# Entrada a los workspaces (ADR 0022). nginx oficial, fijado por digest. El secreto llega por
# variable de entorno (ENTRADA_SECRETO) y el entrypoint de nginx lo sustituye en la plantilla.
FROM nginx:1.31-alpine@sha256:7fc0fb4af7bf006aeb31aea88069976060f8f0a0a86b667126742cc17f4e31ae
RUN rm -f /etc/nginx/conf.d/default.conf
COPY --chmod=0444 default.conf.template /etc/nginx/templates/default.conf.template
# Valida la configuración en el build (un error como una regex mal escrita falla acá, en la CI).
RUN ENTRADA_SECRETO=prueba envsubst '${ENTRADA_SECRETO}' < /etc/nginx/templates/default.conf.template > /etc/nginx/conf.d/default.conf \
 && nginx -t \
 && rm /etc/nginx/conf.d/default.conf
EXPOSE 8080
