# File: Dockerfile - doc-gen-service

# -----------------------
# Étape 1 : Construction (builder)
# -----------------------
    FROM node:23-alpine AS builder

    WORKDIR /app
    
    # Mettre à jour Alpine
    RUN apk update && apk upgrade --no-cache
    
    # Installer les dépendances nécessaires à la compilation (ex: canvas, dev tools)
    RUN apk add --no-cache \
        python3 \
        make \
        g++ \
        cairo-dev \
        pango-dev \
        libjpeg-turbo-dev \
        giflib-dev \
        librsvg-dev \
        pixman-dev
    
    # Copier les fichiers package*.json
    COPY package*.json ./
    
    # 1) Installer toutes les dépendances (y compris devDependencies)
    #    => On évite d’avoir NODE_ENV=production ici, pour ne pas bloquer l’installation des devDependencies
    RUN npm ci
    
    # Copier le reste du code
    COPY . .
    
    # 2) Compiler (TypeScript)
    RUN npm run build
    
    # 3) Copier le dossier templates dans /app/dist/templates (si besoin)
    RUN mkdir -p dist/templates
    COPY templates/ dist/templates/
    
    # 4) Nettoyer les dépendances dev (optionnel) => maintenant qu’on a compilé
    RUN npm prune --production
    
    # -----------------------
    # Étape 2 : Exécution (runtime)
    # -----------------------
    FROM node:23-alpine
    
    WORKDIR /app
    
    # Mise à jour Alpine (libs runtime)
    RUN apk update && apk upgrade --no-cache
    RUN apk add --no-cache \
        python3 \
        cairo \
        pango \
        libjpeg-turbo \
        giflib \
        librsvg \
        pixman
    
    ENV NODE_ENV=production
    ENV PORT=3003
    
    # Copier node_modules et dist depuis le builder
    COPY --from=builder /app/node_modules ./node_modules
    COPY --from=builder /app/dist ./dist
    
    # Créer le dossier data (si nécessaire)
    RUN mkdir -p /app/data
    
    EXPOSE 3003
    
    # Lancer l’application
    CMD ["node", "dist/server.js"]
    