FROM --platform=$BUILDPLATFORM node:26 AS frontend
ARG TARGETOS
ARG TARGETARCH

WORKDIR /surmai
RUN npm install -g corepack && corepack enable

COPY package.json .
COPY pnpm-lock.yaml .
COPY pnpm-workspace.yaml .
RUN pnpm install --frozen-lockfile

ADD src src
ADD public public
COPY eslint.config.js .
COPY index.html .
COPY postcss.config.js .
COPY tsconfig.app.json .
COPY tsconfig.json .
COPY tsconfig.node.json .
COPY vite.config.ts .
RUN pnpm run build

FROM --platform=$BUILDPLATFORM golang:1.27.5-alpine3.24 AS backend
ARG TARGETOS
ARG TARGETARCH

WORKDIR /build

# Copy the go.mod and go.sum files to the /build directory
COPY backend/go.mod .
COPY backend/go.sum .
# The backend shares the file format of the explorer's places with Gazetteer,
# and finds it at ../gazetteer
COPY gazetteer /gazetteer
RUN go mod download

COPY backend .
RUN GOOS=${TARGETOS} GOARCH=${TARGETARCH} go build -o surmai-backend

FROM --platform=$BUILDPLATFORM alpine:3.22 AS litestream
ARG TARGETARCH
ARG LITESTREAM_VERSION=0.5.21

# The release names amd64 x86_64. Each image gets the binary for its own
# architecture, checked against the release's checksums.
WORKDIR /tmp/litestream
RUN case "${TARGETARCH}" in \
      amd64) arch=x86_64 ;; \
      arm64) arch=arm64 ;; \
      *) echo "no Litestream build for ${TARGETARCH}" && exit 1 ;; \
    esac && \
    file="litestream-${LITESTREAM_VERSION}-linux-${arch}.tar.gz" && \
    base="https://github.com/benbjohnson/litestream/releases/download/v${LITESTREAM_VERSION}" && \
    wget -q "${base}/${file}" "${base}/checksums.txt" && \
    grep " ${file}\$" checksums.txt | sha256sum -c - && \
    tar -C /usr/local/bin -xzf "${file}" litestream

FROM alpine:3.22

RUN apk add --no-cache tzdata

COPY backend/init.sh /pb/init.sh
COPY backend/litestream-init.sh /pb/litestream-init.sh
COPY backend/datasets /datasets
COPY --from=frontend /surmai/dist /pb_public
COPY --from=backend /build/surmai-backend /pb/surmai-backend
COPY --from=litestream /usr/local/bin/litestream /usr/local/bin/litestream
COPY litestream.yaml /etc/litestream.yml

EXPOSE 8080

# start PocketBase
CMD ["/pb/litestream-init.sh"]
