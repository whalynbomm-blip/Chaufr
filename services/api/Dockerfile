FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY src ./src
COPY scripts ./scripts
COPY migrations ./migrations
COPY public ./public
EXPOSE 3000
USER node
CMD ["node", "src/server.mjs"]
