# Proxy de salida de los workspaces (ADR 0022). Imagen oficial de Ubuntu, fijada por digest (Dependabot la actualiza).
FROM ubuntu/squid:latest@sha256:6a097f68bae708cedbabd6188d68c7e2e7a38cedd05a176e1cc0ba29e3bbe029
COPY --chmod=0444 squid.conf /etc/squid/squid.conf
# El volumen de logs hereda el dueño de esta carpeta al crearse.
RUN mkdir -p /var/log/squid && chown proxy:proxy /var/log/squid && squid -k parse -f /etc/squid/squid.conf
EXPOSE 3128
