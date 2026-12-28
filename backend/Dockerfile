FROM node:24-bookworm-slim AS build
WORKDIR /market
COPY package*.json ./
COPY admin/package.json admin/
COPY backend/package.json backend/
COPY frontend/package.json frontend/
COPY shared/package.json shared/
RUN npm ci --workspace=backend --include-workspace-root
COPY shared/orderFlow.json shared/
COPY backend backend
RUN npm run build -w backend
FROM node:24-bookworm-slim
WORKDIR /market
COPY --from=build /market /market
WORKDIR /market/backend
RUN mkdir -p .local && chown node:node .local
USER node
CMD ["node","dist/server.js"]
