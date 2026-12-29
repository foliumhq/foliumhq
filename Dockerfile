FROM rust:1.101-alpine AS daemon
RUN apk add --no-cache musl-dev
WORKDIR /daemon
COPY apps/daemon .
RUN cargo build --release --locked

FROM oven/bun:1.4.5-alpine AS build
WORKDIR /folium
COPY . .
RUN bun install --frozen-lockfile
RUN VITE_BACKEND=live bun run --filter dashboard build
RUN bun run --filter server build

FROM oven/bun:1.4.5-alpine
WORKDIR /folium
COPY --from=daemon /daemon/target/release/foliumd .
COPY --from=build /folium/apps/server/dist .
COPY --from=build /folium/apps/server/drizzle drizzle
COPY --from=build /folium/apps/dashboard/dist dashboard/dist
COPY --from=build /folium/apps/dashboard/dist-server dashboard/dist-server
RUN mkdir images && chown bun images
ENV NODE_ENV=production DAEMON_PATH=foliumd DASHBOARD_PATH=/folium/dashboard
USER bun
EXPOSE 3000
CMD ["bun", "main.js"]
