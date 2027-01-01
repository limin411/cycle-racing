# K3s Deployment Guide (`192.168.8.190`)

These manifests deploy **Cycle Racing** into a dedicated `cycle-racing` namespace while reusing the existing shared PostgreSQL service (`postgresql.postgresql.svc.cluster.local:5432`) with an isolated `cycle_racing` database.

> **Important**: Never commit real passwords or Secret manifests to Git. Keep `01-secret.yaml` outside version control with `chmod 600`.

## 1. Create the Isolated PostgreSQL Database & App Role

Connect to the existing PostgreSQL instance as admin and run:

```sql
CREATE ROLE cycle_racing_app LOGIN PASSWORD 'REPLACE_WITH_STRONG_PASSWORD';
CREATE DATABASE cycle_racing OWNER cycle_racing_app;
```

## 2. Build & Import Container Image

```bash
docker build -t cycle-racing:v0.2.0 .
```

Update `image:` in `02-deployment.yaml` to match your local registry or `k3s ctr images import`.

## 3. Configure Secret & Apply

```bash
cp 01-secret.example.yaml /root/k3s/credentials/cycle-racing-secret.yaml
chmod 600 /root/k3s/credentials/cycle-racing-secret.yaml
# Edit DATABASE_URL in /root/k3s/credentials/cycle-racing-secret.yaml

k3s kubectl apply -f 00-namespace.yaml
k3s kubectl apply -f /root/k3s/credentials/cycle-racing-secret.yaml
k3s kubectl apply -f 02-deployment.yaml
k3s kubectl apply -f 03-service.yaml
# Optional Traefik Ingress:
# k3s kubectl apply -f 04-ingress.example.yaml
```

The server runs idempotent schema migrations (`schema_migrations`) automatically at startup. Verify with:

```bash
curl http://192.168.8.190:30380/health
# Expect: {"ok":true,"phase":"lobby","players":0,"db":"postgres"}
```

## 4. Backup & Restore

```bash
pg_dump -h 192.168.8.190 -p 30432 -U cycle_racing_app cycle_racing > cycle_racing_backup.sql
```
