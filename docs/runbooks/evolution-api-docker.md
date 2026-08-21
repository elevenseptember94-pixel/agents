# Running Evolution API in Docker

Runbook for bringing up [evolution-foundation/evolution-api](https://github.com/evolution-foundation/evolution-api)
with the compose stack shipped in that repo (`docker-compose.yaml`: API + Postgres + Redis + manager frontend).

## 1. Clone

```bash
git clone https://github.com/evolution-foundation/evolution-api.git
cd evolution-api
```

## 2. Create `.env`

The compose file reads `.env` for both the API and the Postgres container, but
`.env.example` does not define the `POSTGRES_*` variables that
`docker-compose.yaml` interpolates. Copy the example and fill in the gaps:

```bash
cp .env.example .env

PGPASS=$(openssl rand -hex 16)
APIKEY=$(openssl rand -hex 16 | tr 'a-f' 'A-F')

# API talks to the containers by service name / network alias
sed -i "s|^DATABASE_CONNECTION_URI=.*|DATABASE_CONNECTION_URI='postgresql://evolution:${PGPASS}@evolution-postgres:5432/evolution_db?schema=evolution_api'|" .env
sed -i "s|^CACHE_REDIS_URI=.*|CACHE_REDIS_URI=redis://evolution-redis:6379/6|" .env
sed -i "s|^AUTHENTICATION_API_KEY=.*|AUTHENTICATION_API_KEY=${APIKEY}|" .env

cat >> .env <<ENV

POSTGRES_DATABASE=evolution_db
POSTGRES_USERNAME=evolution
POSTGRES_PASSWORD=${PGPASS}
ENV
```

Notes:
- `evolution-postgres` is the compose service name; `evolution-redis` is a
  network alias declared on the `redis` service. The defaults in `.env.example`
  (`postgres:5432`, `localhost:6379`) do not resolve inside the stack.
- `DATABASE_PROVIDER=postgresql` is already the default in `.env.example`.

## 3. External network

`docker-compose.yaml` declares `dokploy-network` as `external: true`. Outside a
Dokploy host it has to be created once:

```bash
docker network create dokploy-network
```

## 4. Bring it up

```bash
docker compose up -d
docker compose ps
docker logs -f evolution_api
```

The API entrypoint runs `Docker/scripts/deploy_database.sh`, which applies the
Prisma migrations and regenerates the client before `npm run start:prod`.
Expect `Migration succeeded` → `Prisma generate succeeded` → `[SERVER] HTTP - ON: 8080`.

## 5. Verify

```bash
APIKEY=$(grep -m1 '^AUTHENTICATION_API_KEY=' .env | cut -d= -f2)

curl -s http://127.0.0.1:8080/                                   # welcome + version
curl -s -H "apikey: $APIKEY" http://127.0.0.1:8080/instance/fetchInstances   # [] on a fresh install
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8080/instance/fetchInstances  # 401 without the key
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8080/manager/      # bundled manager UI
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3000/              # standalone manager
```

The API binds to `127.0.0.1:8080` (loopback only, per the compose file); the
manager frontend publishes `0.0.0.0:3000`.

## Gotchas

### Manager frontend restart-loops on nginx

`evoapicloud/evolution-manager:latest` ships `/etc/nginx/conf.d/nginx.conf` with

```
gzip_proxied expired no-cache no-store private must-revalidate auth;
```

`must-revalidate` is not a valid `gzip_proxied` parameter, so nginx exits with
`[emerg] invalid value "must-revalidate"` and the container restarts forever.
This is a defect in the published image, not in the compose config. Workaround —
mount a corrected copy:

```bash
mkdir -p Extras/local
docker run --rm --entrypoint cat evoapicloud/evolution-manager:latest \
  /etc/nginx/conf.d/nginx.conf > Extras/local/manager-nginx.conf
sed -i 's/ must-revalidate//' Extras/local/manager-nginx.conf

cat > docker-compose.override.yaml <<'YAML'
services:
  frontend:
    volumes:
      - ./Extras/local/manager-nginx.conf:/etc/nginx/conf.d/nginx.conf:ro
YAML

docker compose up -d frontend
```

The API also serves its own copy of the manager at `/manager/`, so this
container is optional.

### Docker Hub blob CDN blocked behind an egress proxy

In a sandbox whose egress policy allows `registry-1.docker.io` but not
`production.cloudfront.docker.com`, manifests resolve while blob downloads fail
with `Forbidden`, and anonymous pulls additionally hit
`429 Too Many Requests`. Pointing the daemon at a pull-through mirror fixes both:

```bash
cat > /etc/docker/daemon.json <<'JSON'
{ "registry-mirrors": ["https://mirror.gcr.io"] }
JSON
# restart dockerd
```

### Building from source instead

`docker-compose.dev.yaml` builds the local `Dockerfile` (node:24-alpine, Prisma
client generated at build time) rather than pulling `evoapicloud/evolution-api`.
It does not include Postgres or Redis — pair it with `Docker/postgres/` and
`Docker/redis/` or an existing instance.
