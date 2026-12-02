# MinIO built from its official source (github.com/minio/minio), for the hub's attachments.
# MinIO no longer publishes free images; its community edition is distributed as source, so the
# compose file builds it here. The first build downloads the Go modules and takes a few minutes;
# later builds come from Docker's cache.
#   docker compose build minio                                   the release below
#   docker compose build --build-arg MINIO_RELEASE=RELEASE.... minio   another release (a tag of the repository)
ARG GO_VERSION=1.24
FROM golang:${GO_VERSION}-alpine AS build
ARG MINIO_RELEASE=RELEASE.2025-10-15T17-29-55Z
RUN apk add --no-cache git
WORKDIR /src
RUN git clone --depth 1 --branch "${MINIO_RELEASE}" https://github.com/minio/minio.git .
ENV CGO_ENABLED=0 GOTOOLCHAIN=auto
RUN --mount=type=cache,target=/go/pkg/mod --mount=type=cache,target=/root/.cache/go-build \
    go build -trimpath -ldflags "$(go run buildscripts/gen-ldflags.go)" -o /out/minio . && /out/minio --version

FROM alpine:3.22
RUN apk add --no-cache ca-certificates curl && adduser -D -H -u 1000 minio && mkdir -p /data && chown minio:minio /data
COPY --from=build /out/minio /usr/bin/minio
USER minio
VOLUME ["/data"]
EXPOSE 9000 9001
HEALTHCHECK --interval=5s --timeout=3s --retries=10 CMD curl -fsS http://127.0.0.1:9000/minio/health/live || exit 1
ENTRYPOINT ["minio"]
CMD ["server", "/data", "--console-address", ":9001"]
