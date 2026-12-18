# Belanka Plan – Architecture

Tour booking planner for Belanka Travels, served at **https://plan.belankatravels.com**.

## Goals

1. Capture a tour fast with a minimal record: client name, number of people, start date and end date.
2. Come back later and fill in the tour plan: where the group stays, and what happens day by day and hour by hour.
3. **Warn when the schedule overlaps**, and let a user override the warning with a reason.
4. See the whole time frame of all tours on one timeline.
5. Build it as a **service** (versioned REST API plus OpenAPI), so later apps (the public website, a driver app, reports) can reuse the same data. The admin panel is just the first client.

## System overview

```
browser ──HTTPS──▶ nginx on the VPS (certbot) ──▶ 127.0.0.1:3300
                                                     │
                                       ┌─────────────▼─────────────┐
   future apps ── Bearer API key ────▶ │ app (Node, Fastify)       │  /api/v1/*  REST + OpenAPI
                                       │ also serves the admin UI  │  /*         React panel
                                       └─────────────┬─────────────┘
                                       ┌─────────────▼─────────────┐
                                       │ db (PostgreSQL 17)        │  Docker volume, no public port
                                       └───────────────────────────┘
```

| Part | Tech | Folder |
|---|---|---|
| API service | Node.js 26 (24+), TypeScript, Fastify 5, Zod, Drizzle ORM | `apps/api` |
| Admin UI | React 19, Vite, TanStack Query, React Router (built into the same image) | `apps/web` |
| Database | PostgreSQL 17 (Docker) | `deploy/compose.yml` |
| Edge / TLS | nginx + certbot already on the VPS | `deploy/nginx` |
| Release | Git tag → GitHub Actions → GHCR image → `release.sh` on the VPS | `.github/workflows`, `deploy/` |

## Domain model

```
users ──< tours ──< plan_items
              │
              └──< resource_assignments >── resources
schedule_overrides (audit of every "save anyway")
api_keys (for other apps)
```

- **tour**: `reference` (BLT-2026-0001), `clientName`, `pax`, `startDate`, `endDate` (inclusive), `status`
  (`draft → planning → confirmed → completed | cancelled`), optional contact phone and email, and notes.
  Only the first four are needed to create a tour.
- **plan_item**: one entry in the plan. `kind` is `stay | activity | transfer | meal | other`, with `title`,
  `location`, `startsAt`, `endsAt`, `confirmationRef` and `notes`. A *stay* is a hotel night range
  (check-in → check-out).
- **resource**: something that can only be in one place at a time: a guide, driver, vehicle or other.
- **resource_assignment**: a resource booked on a tour for a date range (defaults to the whole tour).

### Times

Itinerary times are **local wall-clock times at the destination** (Sri Lanka), stored as
`timestamp without time zone` and sent as `YYYY-MM-DDTHH:mm`. That is how itineraries are written
and it avoids time-zone drift between browsers. Tour dates are plain `YYYY-MM-DD`.

## Overlap detection

Every write that can affect the schedule runs the conflict checker *before* it saves. If it finds
conflicts, the API answers **409** with the list:

```json
{ "error": "SCHEDULE_CONFLICT", "conflicts": [
  { "code": "STAY_OVERLAP", "message": "Overlaps stay \"Jetwing Lighthouse\" (2026-12-20T14:00 – 2026-12-22T11:00)", "relatedTourId": "…", "relatedItemId": "…" } ] }
```

To save anyway, the client sends the same request again with `"override": { "reason": "…" }`. The
save goes through, and the override (user, reason, conflicts) is written to `schedule_overrides` for audit.

| Code | When |
|---|---|
| `TOUR_OVERLAP` | The tour's dates overlap other active tours and the number running at the same time reaches `MAX_CONCURRENT_TOURS` (default 1). |
| `STAY_OVERLAP` | Two stays in the same tour overlap (check-out day = next check-in is fine). |
| `ITEM_OVERLAP` | Two timed non-stay items in the same tour overlap (activities during a stay are normal). |
| `OUTSIDE_TOUR_DATES` | An item falls outside the tour's start/end dates, including when the tour's dates change. |
| `RESOURCE_DOUBLE_BOOKED` | A guide, driver or vehicle is assigned to two active tours on overlapping days. |

Cancelled tours are ignored by every check. `GET /api/v1/conflicts?from&to` lists every current
conflict in a window, for the dashboard.

## Auth

- **Admin UI**: email and password → signed JWT in an `httpOnly`, `Secure`, `SameSite=Strict` cookie (12 h).
  Login is rate-limited. Passwords are hashed with bcrypt.
- **Other apps**: `Authorization: Bearer blt_…` API keys, created by an admin, stored as SHA-256 hashes,
  with scopes `read` and/or `write`.
- Roles: `admin` (everything, including users and API keys) and `staff` (tours, plans and resources).
- The first admin is seeded from `ADMIN_EMAIL` / `ADMIN_PASSWORD` when the users table is empty.

## API surface (`/api/v1`)

| Method | Path | Notes |
|---|---|---|
| POST | `/auth/login`, `/auth/logout` · GET `/auth/me` | session |
| GET/POST | `/tours` | list (filters: `from`, `to`, `status`, `q`), create minimal tour |
| GET/PATCH/DELETE | `/tours/:id` | GET includes items, assignments and current conflicts |
| POST/PATCH/DELETE | `/tours/:id/items[/:itemId]` | plan entries |
| POST/DELETE | `/tours/:id/assignments[/:assignmentId]` | resource bookings |
| GET/POST/PATCH/DELETE | `/resources[/:id]` | guides, drivers, vehicles |
| GET | `/schedule?from&to` | tours plus items in a window: the main feed for other apps |
| GET | `/conflicts?from&to` | current conflicts in a window |
| GET/POST/PATCH/DELETE | `/users[/:id]` | admin only |
| GET/POST/DELETE | `/api-keys[/:id]` | admin only |
| GET | `/api/health` | liveness, DB check and running version |

Interactive docs: `https://plan.belankatravels.com/api/docs`.

## Deployment

The same method as the website. A `vX.Y.Z` tag makes GitHub Actions run the checks and push
`ghcr.io/<owner>/belanka-plan:vX.Y.Z`. On the VPS, `release.sh vX.Y.Z` backs up the database, pulls and restarts
the app (migrations run on start), and rolls back if `/api/health` doesn't report the new version.
See [deploying.md](deploying.md).

## Roadmap ideas

- Calendar export (iCal feed per guide or driver).
- Day-sheet PDF for drivers.
- Supplier directory (hotels) with capacity.
- Webhooks on tour changes for other apps.
