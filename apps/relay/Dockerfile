FROM rust:1.101-alpine AS build
RUN apk add --no-cache musl-dev
WORKDIR /relay
COPY apps/relay .
RUN --mount=type=cache,target=/usr/local/cargo/registry \
	--mount=type=cache,target=target \
	cargo build --release --locked && cp target/release/relay /usr/local/bin/relay

FROM alpine:3
RUN apk add --no-cache ca-certificates
WORKDIR /relay
COPY --from=build /usr/local/bin/relay /usr/local/bin/relay
EXPOSE 80 443
CMD ["relay"]
