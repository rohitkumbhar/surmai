FROM --platform=$BUILDPLATFORM golang:1.27.5-alpine3.24 AS build
ARG TARGETOS
ARG TARGETARCH

WORKDIR /build
COPY . .
RUN CGO_ENABLED=0 GOOS=${TARGETOS} GOARCH=${TARGETARCH} go build -o /gazetteer .

FROM debian:trixie-slim

# osmium reads and filters OpenStreetMap files; pyosmium applies the changes
# OpenStreetMap publishes to them.
RUN apt-get update && \
    apt-get install -y --no-install-recommends ca-certificates osmium-tool pyosmium && \
    rm -rf /var/lib/apt/lists/*

COPY --from=build /gazetteer /usr/local/bin/gazetteer

# The registry links the image to this repository by its source
LABEL org.opencontainers.image.source="https://github.com/rohitkumbhar/surmai" \
      org.opencontainers.image.title="Gazetteer" \
      org.opencontainers.image.description="Makes small files of points of interest out of OpenStreetMap, for Surmai's destination explorer" \
      org.opencontainers.image.licenses="MIT"

VOLUME /data
EXPOSE 8080

ENTRYPOINT ["gazetteer"]
