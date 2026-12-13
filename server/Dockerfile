FROM node:22-alpine
WORKDIR /srv
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY *.mjs *.json ./
USER node
EXPOSE 3000
CMD ["node", "index.mjs"]
