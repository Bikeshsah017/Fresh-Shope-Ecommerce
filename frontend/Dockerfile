FROM node:24-bookworm-slim AS build
WORKDIR /market
COPY package*.json ./
COPY admin/package.json admin/
COPY backend/package.json backend/
COPY frontend/package.json frontend/
COPY shared/package.json shared/
RUN npm ci --workspace=frontend --include-workspace-root
COPY frontend frontend
COPY shared shared
ARG VITE_ADMIN_URL=http://localhost:5174
ENV VITE_ADMIN_URL=$VITE_ADMIN_URL
RUN npm run build -w frontend
FROM nginx:stable-alpine
COPY frontend/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /market/frontend/dist /usr/share/nginx/html
