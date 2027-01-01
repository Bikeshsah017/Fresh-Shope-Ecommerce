FROM node:24-bookworm-slim AS manifests
WORKDIR /market
COPY package.json package-lock.json ./
COPY admin/package.json admin/
COPY backend/package.json backend/
COPY frontend/package.json frontend/
COPY shared/package.json shared/

FROM manifests AS build
RUN npm ci --include=dev
COPY shared shared
COPY backend backend
COPY frontend frontend
COPY admin admin
# Only public browser settings belong in the build.
ARG VITE_FIREBASE_CONFIG
ARG VITE_FIREBASE_VAPID_KEY
ARG VITE_MAP_TILE_URL
ARG VITE_MAP_ATTRIBUTION
RUN npm run build

FROM manifests AS runtime
ENV NODE_ENV=production WEB_DIST=/market/frontend/dist STAFF_DIST=/market/admin/dist
RUN npm ci --workspace=backend --omit=dev && npm cache clean --force
COPY shared/orderFlow.json shared/
COPY --from=build /market/backend/dist backend/dist
COPY --from=build /market/frontend/dist frontend/dist
COPY --from=build /market/admin/dist admin/dist
WORKDIR /market/backend
RUN mkdir -p .local && chown node:node .local
USER node
CMD ["node", "dist/server.js"]
