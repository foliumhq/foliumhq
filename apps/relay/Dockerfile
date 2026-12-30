FROM oven/bun:1.4.5-alpine AS build
WORKDIR /folium
COPY . .
RUN bun install --frozen-lockfile
RUN bun run --filter relay build

FROM oven/bun:1.4.5-alpine
WORKDIR /relay
COPY --from=fatedier/frps:v0.73.0 /usr/bin/frps /usr/local/bin/frps
COPY --from=build /folium/apps/relay/dist .
COPY apps/relay/frps.json .
ENV NODE_ENV=production
EXPOSE 80 443
CMD ["bun", "main.js"]
