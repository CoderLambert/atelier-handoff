# Dotfile variant .dockerfile -> routes to dockerfile + lsp.dockerfile
FROM alpine:3.20
RUN apk add --no-cache curl
ENTRYPOINT ["sh"]
