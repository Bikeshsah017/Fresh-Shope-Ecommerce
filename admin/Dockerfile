FROM node:24-bookworm-slim AS build
WORKDIR /market
COPY package*.json ./
COPY admin/package.json admin/
COPY backend/package.json backend/
COPY frontend/package.json frontend/
COPY shared/package.json shared/
RUN npm ci --workspace=fresh-shops-admin --include-workspace-root
COPY frontend frontend
COPY shared shared
COPY admin admin
ARG VITE_STOREFRONT_URL=http://localhost:5173
ENV VITE_STOREFRONT_URL=$VITE_STOREFRONT_URL
RUN npm run build -w admin
FROM nginx:stable-alpine
COPY frontend/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /market/admin/dist /usr/share/nginx/html
