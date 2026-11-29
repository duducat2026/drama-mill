# Drama Mill 镜像构建。三阶段：前端静态生成 → 后端生产依赖 → 运行时。
# 默认使用官方 npm/apt 源；国内网络可显式传入 APT_MIRROR、NPM_REGISTRY、
# NODE_DISTURL 与 FFMPEG_BINARIES_URL 构建参数。

# ---------- 阶段 1：前端静态产物 ----------
FROM node:26.13.1-slim AS web

ARG NPM_REGISTRY=https://registry.npmjs.org
ENV npm_config_registry=${NPM_REGISTRY}

WORKDIR /src/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run generate

# ---------- 阶段 2：后端生产依赖（含原生模块编译） ----------
FROM node:26.13.1-slim AS native

ARG APT_MIRROR=
ARG NPM_REGISTRY=https://registry.npmjs.org
ARG NODE_DISTURL=https://nodejs.org/dist
ARG FFMPEG_BINARIES_URL=https://github.com/eugeneware/ffmpeg-static/releases/download

# 仅在显式传入镜像主机时改写 Debian 源；默认保持官方源。
RUN set -eux; if [ -n "${APT_MIRROR}" ]; then \
     for f in /etc/apt/sources.list /etc/apt/sources.list.d/debian.sources; do \
       [ -f "$f" ] && sed -i -e "s|deb.debian.org|${APT_MIRROR}|g" \
         -e "s|security.debian.org|${APT_MIRROR}|g" "$f" || true; \
     done; \
   fi
ENV npm_config_registry=${NPM_REGISTRY} \
    npm_config_disturl=${NODE_DISTURL} \
    FFMPEG_BINARIES_URL=${FFMPEG_BINARIES_URL}
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates python3 make g++ \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /src/backend
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts \
 && npm rebuild sharp ffmpeg-static ffprobe-static

# ---------- 阶段 3：运行时 ----------
FROM node:26.13.1-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates fonts-noto-cjk \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY --from=native /src/backend/node_modules ./backend/node_modules
COPY backend/package.json backend/package-lock.json ./backend/
COPY backend/tsconfig.json ./backend/
COPY backend/src ./backend/src
COPY backend/workspace/skills/ ./backend/workspace/skills/
COPY --from=web /src/frontend/.output/public ./frontend/dist

RUN mkdir -p data/static backend/workspace/skills \
 && chown -R node:node /app/data /app/backend/workspace
ENV NODE_ENV=production \
    PORT=5679 \
    SUBTITLE_FONTS_DIR=/usr/share/fonts/opentype/noto
EXPOSE 5679
VOLUME ["/app/data", "/app/backend/workspace"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||5679)+'/api/v1/health/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

USER node
CMD ["./backend/node_modules/.bin/tsx", "backend/src/bootstrap.ts"]
