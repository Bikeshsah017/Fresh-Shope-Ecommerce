FROM node:24-bookworm-slim AS manifests
WORKDIR /market
COPY package.json package-lock.json ./
COPY admin/package.json admin/
COPY backend/package.json backend/
COPY frontend/package.json frontend/
COPY shared/package.json shared/

FROM manifests AS build
RUN npm ci --workspace=backend --include-workspace-root --include=dev
COPY shared shared
COPY backend backend
RUN npm run build -w backend

FROM manifests AS runtime
ENV NODE_ENV=production
RUN npm ci --workspace=backend --omit=dev && npm cache clean --force
COPY shared/orderFlow.json shared/
COPY --from=build /market/backend/dist backend/dist
WORKDIR /market/backend
USER node
# Free web services have no pre-deploy command. Setup is opt-in and idempotent.
CMD ["sh", "-ec", "if [ -n \"$BOOTSTRAP_ADMIN_PASSWORD\" ]; then node dist/bootstrap.js; unset BOOTSTRAP_ADMIN_PASSWORD; fi; exec node dist/server.js"]
