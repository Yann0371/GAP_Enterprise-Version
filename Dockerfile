# -------- Étape 1 : build --------
FROM node:23-alpine AS builder
WORKDIR /app

RUN apk update && apk upgrade --no-cache
RUN apk add --no-cache \
  python3 make g++ cairo-dev pango-dev libjpeg-turbo-dev giflib-dev librsvg-dev pixman-dev

COPY package*.json ./
RUN npm ci

COPY . .
# -> ton script build copie déjà les templates dans dist/templates
RUN npm run build

# garder uniquement les deps prod pour l'image finale
RUN npm prune --production

# -------- Étape 2 : runtime --------
FROM node:23-alpine
WORKDIR /app

RUN apk update && apk upgrade --no-cache
RUN apk add --no-cache python3 cairo pango libjpeg-turbo giflib librsvg pixman

ENV NODE_ENV=production
ENV PORT=3003

COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
RUN mkdir -p /app/data

EXPOSE 3003
CMD ["node", "dist/server.js"]
