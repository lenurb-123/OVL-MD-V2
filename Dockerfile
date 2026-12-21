FROM node:20-bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg git ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /ovl_bot

# Installe d'abord les dépendances (cache Docker), puis copie CE dépôt
# (l'original clonait le dépôt d'origine, ignorant vos correctifs).
COPY package*.json ./
RUN npm install --omit=dev --omit=optional && npm cache clean --force
COPY . .

ENV NODE_ENV=production
EXPOSE 3000
HEALTHCHECK --interval=60s --timeout=5s CMD node -e "fetch('http://localhost:'+(process.env.PORT||3000)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "Ovl.js"]
