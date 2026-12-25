# BrewHive for your own server: the app, short links and sync in one. compose.yaml builds it and puts
# HTTPS in front. How to use it: server/README.md, "With Docker".

FROM node:22-slim AS build
WORKDIR /brewhive
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY index.html vite.config.ts tsconfig.json ./
COPY public public
COPY src src
# The app is built for one address, so a new address needs a new build.
ARG ADDRESS
RUN case "$ADDRESS" in \
      http://*/* | https://*/*) echo 'ADDRESS in .env must end after the name, with no / after it.' >&2; exit 1 ;; \
      http://?* | https://?*) ;; \
      *) echo 'ADDRESS in .env must start with https://, such as https://brew.example.com.' >&2; exit 1 ;; \
    esac; \
    VITE_CLOUD_URL="$ADDRESS" VITE_SHORT_LINK_START="$ADDRESS/#" npm run build

FROM node:22-slim
WORKDIR /brewhive
COPY package.json ./
# The server reads recipes with the app's own code, and needs no packages.
COPY src src
COPY server/package.json server/
COPY server/src server/src
COPY docker/start.sh /usr/local/bin/brewhive
COPY --from=build /brewhive/dist dist
ARG ADDRESS
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8787 APP_DIR=dist DB_FILE=/data/brewhive.db \
    ADDRESS=$ADDRESS ADD_START=$ADDRESS/#/r/
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --start-interval=1s \
  CMD ["node", "-e", "fetch('http://127.0.0.1:8787/').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["sh", "/usr/local/bin/brewhive"]
