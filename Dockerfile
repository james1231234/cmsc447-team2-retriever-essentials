# using slimmer debian-based image to reduce image size
FROM node:22-bookworm-slim

WORKDIR /app

# dependency manifest files (cached layer)
COPY server/package.json server/package-lock.json ./

# install dependencies
RUN npm ci

# backend src code
COPY server/ ./

EXPOSE 3001

# create tables + synthetic demo data if missing, then start the API
CMD ["sh", "-c", "npm run db:setup && npm run dev"]
