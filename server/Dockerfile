FROM node:22-alpine
WORKDIR /srv
COPY package.json *.mjs ./
USER node
EXPOSE 3000
CMD ["node", "index.mjs"]
