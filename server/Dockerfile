FROM node:22-bookworm-slim AS dependencies
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ pkg-config libcairo2-dev libpango1.0-dev libjpeg-dev libgif-dev librsvg2-dev && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl libcairo2 libpango-1.0-0 libpangocairo-1.0-0 libjpeg62-turbo libgif7 librsvg2-2 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
RUN curl --fail --silent --show-error https://truststore.pki.rds.amazonaws.com/us-east-1/us-east-1-bundle.pem -o /app/rds-ca.pem
COPY --from=dependencies /app/node_modules ./node_modules
COPY --chown=node:node . .
USER node
ENV NODE_ENV=production PORT=3001
EXPOSE 3001
CMD ["node", "index.js"]
