# Belanka Plan

Tour booking planner for Belanka Travels: **https://plan.belankatravels.com**

- **Quick capture**: record a tour with just the client name, number of people and start/end dates.
- **Plan it later**: stays (hotel, check-in/out), activities, transfers and meals, day by day and hour by hour.
- **Overlap alerts**: overlapping tours, two hotels on the same night, clashing plan entries, entries outside
  the tour dates, and a guide, driver or vehicle booked on two tours. Each alert can be overridden with a reason,
  which is kept in the tour's history.
- **Timeline** of every tour across the months, with conflicts highlighted.
- **A service first**: a versioned REST API (`/api/v1`) with OpenAPI docs and API keys, so future apps can use
  the same schedule. The admin panel is one client of it.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the design and [docs/deploying.md](docs/deploying.md) to go live.

## Stack

Node.js + TypeScript · Fastify · Drizzle ORM · PostgreSQL (Docker) · React + Vite · GitHub Actions → GHCR → VPS

```
apps/api     REST API service       (Fastify, Drizzle, Zod, OpenAPI); also serves the built admin panel
apps/web     Admin panel            (React, TanStack Query)
deploy/      VPS files: compose.yml, release.sh, backup.sh, restore.sh, nginx config
Dockerfile   One production image: API + admin panel
docs/        Architecture and deployment guides
```

## Local development

Requires Node 24+ (26 recommended, as in production).

```bash
npm install
cp apps/api/.env.example apps/api/.env
```

**Database option A: Postgres in Docker** (same as production)

```bash
npm run db:up
```

**Database option B: no Docker.** In `apps/api/.env`, set `DATABASE_URL=pglite://./.data/dev` to use an
embedded Postgres that stores its data in `apps/api/.data`.

Then start the API (port 3000) and the admin panel (port 5173):

```bash
npm run dev
```

Open http://localhost:5173 and sign in with `ADMIN_EMAIL` / `ADMIN_PASSWORD` from `apps/api/.env`.
API docs: http://localhost:3000/api/docs

To try the production image locally (Postgres + app): `docker compose up --build`, then open http://localhost:8080.

## Tests

```bash
npm test         # overlap rules plus end-to-end API tests on an in-memory Postgres
npm run typecheck
```

## Releasing

Push a tag: `git tag -a v1.1.0 -m "..." && git push origin main v1.1.0`. GitHub Actions builds
`ghcr.io/<owner>/belanka-plan:v1.1.0`; on the VPS run `./release.sh v1.1.0`. It backs up the database, applies
migrations on start, checks health, and rolls back on failure. Details in [docs/deploying.md](docs/deploying.md).

## Using the API from another app

1. In the admin panel, go to **API keys → New key** (read-only or read/write).
2. Call the API with the key:

```bash
curl -H "Authorization: Bearer blt_..." \
  "https://plan.belankatravels.com/api/v1/schedule?from=2027-01-01&to=2027-01-31"
```

Writes that overlap the schedule return `409 SCHEDULE_CONFLICT` with a `conflicts` list. Send the same
request again with `"override": { "reason": "..." }` to save anyway.
