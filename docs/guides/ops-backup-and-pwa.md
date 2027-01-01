# Operations, Backup & PWA Deployment Guide

This guide covers long-running LAN / K3s hosting, event customization via `ADMIN_TOKEN`, PostgreSQL backup/restore, and PWA limitations over plain HTTP.

## 1. Environment Variables

| Variable | Default | Notes |
| :--- | :--- | :--- |
| `PORT` | `3000` | HTTP/WebSocket listen port. |
| `HOST` | auto-detect | Bind address override if VPN/TUN adapters confuse LAN detection. |
| `PUBLIC_URL` | empty | Full public URL printed into QR codes behind Traefik / reverse proxy. |
| `DATABASE_URL` | empty | Optional PostgreSQL URI. Leave empty for zero-DB in-memory mode. |
| `DB_REQUIRED` | `false` | `false` logs a warning and falls back to memory if DB is unreachable. |
| `ADMIN_TOKEN` | empty | **Fail-closed**: when unset, all `/api/admin/*` endpoints return `503`. |
| `EVENT_TITLE` / `EVENT_SUBTITLE` / `EVENT_ANNOUNCEMENT` | defaults | Startup defaults for `/tv` broadcast marquee and page title. |

## 2. Admin Operations (`ADMIN_TOKEN`)

Pass `Authorization: Bearer <token>` or `X-Admin-Token: <token>`:

```bash
# Update event title, banner and accent color live
curl -X POST http://127.0.0.1:3000/api/admin/event-config \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"title":"Company Bike Night","announcement":"Top 3 win prizes!","accentColor":"#10b981"}'

# Export recent match results CSV (formula-injection neutralized)
curl -H "Authorization: Bearer $ADMIN_TOKEN" \
  http://127.0.0.1:3000/api/admin/export-results.csv -o results.csv

# Reset tonight's leaderboards, match history, cups & ghosts
curl -X POST -H "Authorization: Bearer $ADMIN_TOKEN" \
  http://127.0.0.1:3000/api/admin/reset-records
```

## 3. PostgreSQL Backup & Restore

```bash
# Logical backup of isolated cycle_racing database
pg_dump "$DATABASE_URL" --no-owner --format=custom -f cycle_racing-$(date +%Y%m%d).dump

# Restore into a clean cycle_racing database
pg_restore --clean --if-exists --no-owner -d "$DATABASE_URL" cycle_racing-YYYYMMDD.dump
```

When running on K3s with Longhorn, pair nightly `pg_dump` exports with Longhorn volume snapshots. Keep the app Deployment at `replicas: 1` and `strategy: Recreate` because the authoritative 30 Hz room simulation lives in process memory.

## 4. PWA & HTTPS Matrix

| Access URL | Game & `/tv` | Installable PWA / Service Worker |
| :--- | :--- | :--- |
| `http://localhost:3000` / `http://127.0.0.1:3000` | Full | Enabled |
| `https://<lan-domain>` (trusted cert via Traefik) | Full | Enabled |
| `http://192.168.x.x:3000` (plain LAN HTTP) | Full | Manifest present; SW skipped by browser security rules |

The Service Worker caches only static shell assets and strictly bypasses `/api/*`, `/health`, and `/ws`.

## 5. Physical Device QA Checklist

- iOS Safari (portrait & landscape): safe-area insets, audio unlock after first tap, `interrupted` resume after app switch.
- Android Chrome: WebGL frame stability (adaptive DPR), touch steering responsiveness, no accidental pull-to-refresh.
- WeChat in-app browser: top open-in-browser banner spacing does not clip HUD chips or minimap.
- Projector / TV (`/tv`): crisp QR readability at 3–5 m, auto-director cycling (`[0-4]` override), zero seat consumption in `/health`.
