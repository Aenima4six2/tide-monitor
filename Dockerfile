FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./

RUN npm ci --no-audit --no-fund

COPY .gitignore index.html vite.config.ts tsconfig.json playwright.config.ts ./
COPY public/ public/
COPY shared/ shared/
COPY web/ web/
COPY server/ server/
COPY e2e/ e2e/
COPY scripts/ scripts/

RUN npm run lint && \
    npm run check && \
    npm run build && \
    npm prune --omit=dev --no-audit --no-fund


FROM node:24-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8787 DATA_DIR=/app/data REQUIRE_AUTH=1
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules/ node_modules/
COPY --from=build /app/dist/ dist/
COPY --from=build /app/shared/ shared/
COPY --from=build /app/server/ server/

RUN mkdir -p /app/data && chown node:node /app/data

USER node
EXPOSE 8787

HEALTHCHECK --interval=30s --timeout=3s CMD node -e "fetch('http://127.0.0.1:8787/api/health').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"
CMD ["node", "server/index.ts"]
