# Entrada a los workspaces (ADR 0022). nginx oficial, fijado por digest. El secreto llega por
# variable de entorno (ENTRADA_SECRETO) y el entrypoint de nginx lo sustituye en la plantilla.
FROM nginx:1.31-alpine@sha256:25a0ee122bb000ec1286aa01f6dd34c8e01fb1a2c730e723398c513093cdc2c8
RUN rm -f /etc/nginx/conf.d/default.conf
COPY --chmod=0444 default.conf.template /etc/nginx/templates/default.conf.template
# Valida la configuración en el build (un error como una regex mal escrita falla acá, en la CI).
RUN ENTRADA_SECRETO=prueba envsubst '${ENTRADA_SECRETO}' < /etc/nginx/templates/default.conf.template > /etc/nginx/conf.d/default.conf \
 && nginx -t \
 && rm /etc/nginx/conf.d/default.conf
EXPOSE 8080
