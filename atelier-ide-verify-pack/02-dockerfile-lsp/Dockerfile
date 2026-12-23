# Standard Dockerfile -> routes to dockerfile + lsp.dockerfile
FROM node:24-alpine AS builder
WORKDIR /app
COPY package.json ./
RUN npm ci --omit=dev
EXPOSE 3000
CMD ["node", "server.js"]
