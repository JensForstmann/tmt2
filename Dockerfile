FROM node:24 AS build_image
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
COPY backend/package.json backend/
COPY frontend/package.json frontend/
RUN npm ci
COPY common common
COPY backend/src backend/src
COPY backend/tsconfig.json backend/tsoa.json backend/
COPY frontend/src frontend/src
COPY frontend/index.html frontend/tsconfig.json frontend/vite.config.mts frontend/
RUN npm run build
# reinstall without dev dependencies for the final image
RUN npm ci -w backend --omit=dev

FROM node:24
ENV TINI_VERSION=v0.19.0
ADD https://github.com/krallin/tini/releases/download/${TINI_VERSION}/tini /tini
RUN chmod +x /tini
COPY --from=build_image /app/backend/package.json /app/backend/swagger.json /app/backend/
COPY --from=build_image /app/backend/dist /app/backend/dist
COPY --from=build_image /app/node_modules /app/node_modules
COPY --from=build_image /app/frontend/dist /app/frontend/dist
VOLUME /app/backend/storage
EXPOSE 8080
ARG TMT_COMMIT_SHA
ENV TMT_COMMIT_SHA=${TMT_COMMIT_SHA}
ARG TMT_VERSION
ENV TMT_VERSION=${TMT_VERSION}
RUN date -u +"%Y-%m-%dT%H:%M:%SZ" > /app/.TMT_IMAGE_BUILD_TIMESTAMP
WORKDIR /app/backend
CMD ["/tini", "node", "./dist/backend/src/index.js"]
