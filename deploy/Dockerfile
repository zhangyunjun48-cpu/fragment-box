FROM public.ecr.aws/docker/library/node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
ARG FRAGMENT_BASE_PATH=/fragment-box/
ENV FRAGMENT_BASE_PATH=$FRAGMENT_BASE_PATH
RUN npm run build

FROM public.ecr.aws/docker/library/node:24-bookworm-slim
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4317 FRAGMENT_DATA_DIR=/data
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/dist-server ./dist-server
USER node
EXPOSE 4317
CMD ["node", "--max-old-space-size=384", "dist-server/server/index.js"]
