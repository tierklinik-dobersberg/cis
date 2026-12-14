
# Build the frontend
FROM node:18 AS builder
ARG CONFIGURATION="production"
ARG GITHUB_TOKEN

WORKDIR /app/ui

COPY ui/.npmrc ui/package.json ui/pnpm-lock.yaml ./
# Pin pnpm to a version matching the lockfile: newer versions (e.g. 12) do not
# expand environment variables in the auth token of a project's .npmrc (so
# the GitHub token is not sent) and reject this lockfile.
RUN --mount=type=secret,id=github_token \
  npm install -g pnpm@9.15.9 && \
  export GITHUB_TOKEN="$(cat /run/secrets/github_token)" && pnpm install --frozen-lockfile

RUN npx browserslist@latest --update-db

COPY ./ui .
RUN echo "Building frontend in configuration $CONFIGURATION"
RUN NG_BUILD_MANGLE=false npx ng build --configuration $CONFIGURATION && rm -r .angular/cache node_modules

# Build cisd
FROM golang:1.23 AS build

RUN update-ca-certificates

WORKDIR /go/src/app

COPY go.mod .

ENV GO111MODULE=on
RUN go mod download
RUN go mod verify

COPY . .

COPY --from=builder /app/cmds/cisd/ui /go/src/app/cmds/cisd/ui

RUN CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -o /go/bin/cisd ./cmds/cisd

FROM gcr.io/distroless/base

COPY --from=build /go/bin/cisd /go/bin/cisd
EXPOSE 3000
ENTRYPOINT ["/go/bin/cisd"]
