# K3s Deployment Guide (`192.168.8.190`)

These manifests deploy **Cycle Racing** into a dedicated `cycle-racing` namespace exposed on **NodePort `30380`**, while reusing the existing shared PostgreSQL service (`postgresql.postgresql.svc.cluster.local:5432`) with an isolated `cycle_racing` database.

> **Important**: Never commit real passwords, `ADMIN_TOKEN`, or Secret manifests to Git. Keep `/root/k3s/credentials/cycle-racing-secret.yaml` outside version control with `chmod 600`.

## Automated Deployment (`deploy.sh`)

`deploy.sh` automates the full K3s workflow used across `/root/k3s`:

1. Prints current cluster CPU/memory headroom (`kubectl top nodes` and allocated requests/limits).
2. Builds `docker.io/library/cycle-racing:<IMAGE_TAG>` (`linux/amd64`) from `Dockerfile`.
3. Exports the image via `docker save` and imports it into K3s containerd (`k3s ctr -n k8s.io images import`).
4. Syncs rendered manifests into `/root/k3s/cycle-racing-k3s/`.
5. On first deploy (when `/root/k3s/credentials/cycle-racing-secret.yaml` does not exist), generates random credentials (`0600`, never printed), creates the isolated `cycle_racing_app` role and `cycle_racing` database in PostgreSQL, and saves `DATABASE_URL` + `ADMIN_TOKEN`.
6. Applies namespace, secret, deployment (`replicas: 1`, `strategy: Recreate`), and NodePort service (`30380`).
7. Waits for rollout and runs smoke checks on `/health`, `/`, `/tv`, `/api/event-config`, `/api/lan-info`, and unauthenticated `/api/admin/event-config` (`401`).

### Deploy from a Developer Machine (no source checkout needed on server)

```bash
TAG="$(git rev-parse --short HEAD)-$(date +%Y%m%d%H%M%S)"
git archive --format=tar HEAD | ssh root@192.168.8.190 "
  set -euo pipefail
  SRC=\$(mktemp -d)
  trap 'rm -rf \"\$SRC\"' EXIT
  tar -xf - -C \"\$SRC\"
  SOURCE_DIR=\"\$SRC\" bash \"\$SRC/deploy/k3s/deploy.sh\" '${TAG}'
"
```

### Deploy Directly on `192.168.8.190`

```bash
SOURCE_DIR=/path/to/cycle-racing /root/k3s/cycle-racing-k3s/deploy.sh
```

## Manual Steps (Reference)

If provisioning manually instead of using `deploy.sh`:

```sql
CREATE ROLE cycle_racing_app LOGIN PASSWORD 'REPLACE_WITH_STRONG_PASSWORD';
CREATE DATABASE cycle_racing OWNER cycle_racing_app;
```

```bash
cp 01-secret.example.yaml /root/k3s/credentials/cycle-racing-secret.yaml
chmod 600 /root/k3s/credentials/cycle-racing-secret.yaml
# Edit DATABASE_URL and ADMIN_TOKEN in /root/k3s/credentials/cycle-racing-secret.yaml

k3s kubectl apply -f 00-namespace.yaml
k3s kubectl apply -f /root/k3s/credentials/cycle-racing-secret.yaml
sed 's|__IMAGE_TAG__|v1.0.0|g' 02-deployment.yaml | k3s kubectl apply -f -
k3s kubectl apply -f 03-service.yaml
# Optional Traefik Ingress:
# k3s kubectl apply -f 04-ingress.example.yaml
```

The server runs idempotent schema migrations (`schema_migrations`) automatically at startup. Verify with:

```bash
curl http://192.168.8.190:30380/health
# Expect: {"ok":true,"phase":"lobby","players":0,"tvWatchers":0,"db":"postgres"}
```

## Backup & Restore

```bash
pg_dump -h 192.168.8.190 -p 30432 -U cycle_racing_app cycle_racing > cycle_racing_backup.sql
```
