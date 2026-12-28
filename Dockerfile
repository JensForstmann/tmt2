FROM node:26 AS build_image
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
COPY backend/package.json backend/
COPY frontend/package.json frontend/
RUN npm ci
COPY common common
COPY backend/src backend/src
COPY backend/tsconfig.json backend/tsoa.json backend/
COPY frontend/src frontend/src
COPY frontend/public frontend/public
COPY frontend/index.html frontend/tsconfig.json frontend/vite.config.mts frontend/
RUN npm run build
# reinstall without dev dependencies for the final image
RUN npm ci -w backend --omit=dev

FROM node:26-slim
ENV NODE_ENV=production
RUN apt-get update \
	&& apt-get install -y --no-install-recommends tini \
	&& rm -rf /var/lib/apt/lists/*
COPY --from=build_image /app/backend/package.json /app/backend/swagger.json /app/backend/
COPY --from=build_image /app/backend/dist /app/backend/dist
COPY --from=build_image /app/node_modules /app/node_modules
COPY --from=build_image /app/frontend/dist /app/frontend/dist
COPY docker-entrypoint.sh /app/
VOLUME /app/backend/storage
EXPOSE 8080
ARG TMT_COMMIT_SHA
ENV TMT_COMMIT_SHA=${TMT_COMMIT_SHA}
ARG TMT_VERSION
ENV TMT_VERSION=${TMT_VERSION}
RUN date -u +"%Y-%m-%dT%H:%M:%SZ" > /app/.TMT_IMAGE_BUILD_TIMESTAMP
WORKDIR /app/backend
# started with sh, so the script doesn't have to be executable
ENTRYPOINT ["tini", "--", "sh", "/app/docker-entrypoint.sh"]
CMD ["node", "./dist/backend/src/index.js"]
