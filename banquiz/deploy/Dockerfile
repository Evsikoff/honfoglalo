FROM golang:1.27.5-alpine@sha256:8a75a689dd0c842764e6df05ff6d8a06fd2c2824f3668352f747bef28e6b39fa AS build
WORKDIR /src
COPY go.mod ./
COPY banquiz/*.go ./banquiz/
COPY banquiz/web/ ./banquiz/web/
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/banquiz ./banquiz

FROM alpine:3.24.4@sha256:f59abe656b692d901e184be3445e084786602108599d2a51d229c0f5a48c71bf AS runtime
WORKDIR /app
COPY --from=build /out/banquiz /app/banquiz
USER 10001:10001
EXPOSE 8790
ENTRYPOINT ["/app/banquiz"]

# Northflank собирает последний этап. На VPS Compose монтирует курсы отдельно.
FROM runtime AS standalone
COPY assets/courses/ /app/assets/courses/
