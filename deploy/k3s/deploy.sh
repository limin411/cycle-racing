#!/usr/bin/env bash
set -euo pipefail

# Automated idempotent K3s deployment for Cycle Racing (192.168.8.190:/root/k3s).
# Follows the same build -> docker save -> k3s ctr import -> apply -> smoke check
# pattern used by other services in /root/k3s.
#
# Usage (on the K3s host):
#   SOURCE_DIR=/path/to/cycle-racing ./deploy.sh [IMAGE_TAG]
#   ./deploy.sh [IMAGE_TAG]   # when invoked inside the repository checkout

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if [[ -n "${SOURCE_DIR:-}" ]]; then
  REPO_ROOT="$(cd "${SOURCE_DIR}" && pwd)"
elif [[ -f "${PWD}/Dockerfile" && -d "${PWD}/deploy/k3s" ]]; then
  REPO_ROOT="${PWD}"
elif [[ -f "${SCRIPT_DIR}/../../Dockerfile" ]]; then
  REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
else
  echo "ERROR: Could not locate repository root (set SOURCE_DIR=/path/to/cycle-racing)." >&2
  exit 2
fi

if [[ ! -f "${REPO_ROOT}/Dockerfile" ]]; then
  echo "ERROR: Dockerfile not found in ${REPO_ROOT}." >&2
  exit 2
fi

MANIFEST_DIR="${REPO_ROOT}/deploy/k3s"
K3S_DIR="${K3S_DIR:-/root/k3s/cycle-racing-k3s}"
SECRET_FILE="${SECRET_FILE:-/root/k3s/credentials/cycle-racing-secret.yaml}"
NAMESPACE="cycle-racing"
DEPLOYMENT="cycle-racing"
NODEPORT="${NODEPORT:-30380}"
NODEPORT_URL="http://127.0.0.1:${NODEPORT}"
PUBLIC_IP="${PUBLIC_IP:-192.168.8.190}"
PG_NAMESPACE="${PG_NAMESPACE:-postgresql}"
PG_POD="${PG_POD:-postgresql-0}"
PG_DB="cycle_racing"
PG_ROLE="cycle_racing_app"

if [[ -n "${1:-}" ]]; then
  RAW_TAG="$1"
elif git -C "${REPO_ROOT}" rev-parse --short HEAD >/dev/null 2>&1; then
  RAW_TAG="$(git -C "${REPO_ROOT}" rev-parse --short HEAD)-$(date +%Y%m%d%H%M%S)"
else
  RAW_TAG="v1.0.0-$(date +%Y%m%d%H%M%S)"
fi

IMAGE_TAG="$(printf '%s' "${RAW_TAG}" | tr -c 'A-Za-z0-9._-' '-' | sed 's/^-*//;s/-*$//')"
if [[ -z "${IMAGE_TAG}" ]]; then
  echo "ERROR: Resolved IMAGE_TAG is empty." >&2
  exit 2
fi

IMAGE_REPO="docker.io/library/cycle-racing"
IMAGE_REF="${IMAGE_REPO}:${IMAGE_TAG}"

KUBECTL=(k3s kubectl)

echo "==> Checking cluster resource headroom"
"${KUBECTL[@]}" top nodes 2>/dev/null || true
"${KUBECTL[@]}" describe node | sed -n '/Allocated resources:/,/Events:/p' || true

ensure_base_image() {
  local img="$1"
  if ! docker image inspect "${img}" >/dev/null 2>&1; then
    echo "==> Pulling base image ${img}"
    docker pull --platform=linux/amd64 "${img}"
  fi
}

ensure_base_image "node:24-alpine"

echo "==> Building image ${IMAGE_REF} from ${REPO_ROOT}"
docker build --pull=false --platform=linux/amd64 -f "${REPO_ROOT}/Dockerfile" -t "${IMAGE_REF}" "${REPO_ROOT}"

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "${TMP_DIR}"' EXIT

echo "==> Exporting image and importing into K3s containerd"
docker save --platform=linux/amd64 -o "${TMP_DIR}/image.tar" "${IMAGE_REF}"
k3s ctr -n k8s.io images import --platform linux/amd64 "${TMP_DIR}/image.tar"
k3s ctr -n k8s.io images ls -q | grep -Fx "${IMAGE_REF}" >/dev/null

echo "==> Syncing rendered manifests to ${K3S_DIR}"
mkdir -p "${K3S_DIR}"
cp "${MANIFEST_DIR}/00-namespace.yaml" "${K3S_DIR}/00-namespace.yaml"
cp "${MANIFEST_DIR}/01-secret.example.yaml" "${K3S_DIR}/01-secret.example.yaml"
sed "s|__IMAGE_TAG__|${IMAGE_TAG}|g" "${MANIFEST_DIR}/02-deployment.yaml" > "${K3S_DIR}/02-deployment.yaml"
cp "${MANIFEST_DIR}/03-service.yaml" "${K3S_DIR}/03-service.yaml"
cp "${MANIFEST_DIR}/04-ingress.example.yaml" "${K3S_DIR}/04-ingress.example.yaml"
cp "${MANIFEST_DIR}/README.md" "${K3S_DIR}/README.md"
cp "${MANIFEST_DIR}/deploy.sh" "${K3S_DIR}/deploy.sh"
chmod +x "${K3S_DIR}/deploy.sh"

echo "==> Ensuring namespace ${NAMESPACE}"
"${KUBECTL[@]}" apply -f "${K3S_DIR}/00-namespace.yaml"

ensure_secret_and_db() {
  if [[ -f "${SECRET_FILE}" ]]; then
    echo "==> Using existing secret manifest ${SECRET_FILE}"
    chmod 600 "${SECRET_FILE}"
    "${KUBECTL[@]}" apply -f "${SECRET_FILE}" >/dev/null
    return 0
  fi

  mkdir -p "$(dirname "${SECRET_FILE}")"
  chmod 700 "$(dirname "${SECRET_FILE}")"

  local admin_token
  admin_token="$(openssl rand -hex 24)"

  if "${KUBECTL[@]}" -n "${PG_NAMESPACE}" get pod "${PG_POD}" >/dev/null 2>&1; then
    echo "==> Provisioning isolated PostgreSQL role/database (${PG_ROLE}/${PG_DB})"
    local role_exists db_exists
    role_exists="$("${KUBECTL[@]}" -n "${PG_NAMESPACE}" exec "${PG_POD}" -- psql -U postgres -tAc "SELECT 1 FROM pg_roles WHERE rolname = '${PG_ROLE}'" | tr -d '[:space:]')"
    if [[ "${role_exists}" == "1" ]]; then
      echo "ERROR: PostgreSQL role '${PG_ROLE}' already exists, but ${SECRET_FILE} is missing." >&2
      echo "       Restore ${SECRET_FILE} manually instead of rotating the password." >&2
      exit 1
    fi

    local db_pass
    db_pass="$(openssl rand -hex 24)"
    "${KUBECTL[@]}" -n "${PG_NAMESPACE}" exec -i "${PG_POD}" -- psql -U postgres -v ON_ERROR_STOP=1 >/dev/null <<SQL
CREATE ROLE ${PG_ROLE} LOGIN PASSWORD '${db_pass}';
SQL

    db_exists="$("${KUBECTL[@]}" -n "${PG_NAMESPACE}" exec "${PG_POD}" -- psql -U postgres -tAc "SELECT 1 FROM pg_database WHERE datname = '${PG_DB}'" | tr -d '[:space:]')"
    if [[ "${db_exists}" != "1" ]]; then
      "${KUBECTL[@]}" -n "${PG_NAMESPACE}" exec -i "${PG_POD}" -- psql -U postgres -v ON_ERROR_STOP=1 >/dev/null <<SQL
CREATE DATABASE ${PG_DB} OWNER ${PG_ROLE};
SQL
    else
      "${KUBECTL[@]}" -n "${PG_NAMESPACE}" exec -i "${PG_POD}" -- psql -U postgres -v ON_ERROR_STOP=1 >/dev/null <<SQL
ALTER DATABASE ${PG_DB} OWNER TO ${PG_ROLE};
SQL
    fi

    (
      set +x
      umask 077
      cat > "${SECRET_FILE}" <<YAML
apiVersion: v1
kind: Secret
metadata:
  name: cycle-racing-secret
  namespace: ${NAMESPACE}
type: Opaque
stringData:
  DATABASE_URL: "postgresql://${PG_ROLE}:${db_pass}@postgresql.${PG_NAMESPACE}.svc.cluster.local:5432/${PG_DB}"
  ADMIN_TOKEN: "${admin_token}"
YAML
      chmod 600 "${SECRET_FILE}"
    )
    unset db_pass
  else
    echo "==> PostgreSQL pod ${PG_NAMESPACE}/${PG_POD} not found; creating secret with ADMIN_TOKEN only (memory fallback)"
    (
      set +x
      umask 077
      cat > "${SECRET_FILE}" <<YAML
apiVersion: v1
kind: Secret
metadata:
  name: cycle-racing-secret
  namespace: ${NAMESPACE}
type: Opaque
stringData:
  ADMIN_TOKEN: "${admin_token}"
YAML
      chmod 600 "${SECRET_FILE}"
    )
  fi

  unset admin_token
  "${KUBECTL[@]}" apply -f "${SECRET_FILE}" >/dev/null
}

ensure_secret_and_db

echo "==> Applying Deployment and NodePort Service"
"${KUBECTL[@]}" apply -f "${K3S_DIR}/02-deployment.yaml"
"${KUBECTL[@]}" apply -f "${K3S_DIR}/03-service.yaml"

echo "==> Waiting for rollout"
"${KUBECTL[@]}" -n "${NAMESPACE}" rollout status "deployment/${DEPLOYMENT}" --timeout=120s

echo "==> Running smoke checks against ${NODEPORT_URL}"
wait_for_health() {
  local body=""
  for _ in $(seq 1 30); do
    if body="$(curl -sf --max-time 5 "${NODEPORT_URL}/health" 2>/dev/null)" && printf '%s' "${body}" | grep -q '"ok":true'; then
      printf '%s\n' "${body}"
      return 0
    fi
    sleep 1
  done
  echo "ERROR: /health did not become ready at ${NODEPORT_URL}/health" >&2
  return 1
}

HEALTH_JSON="$(wait_for_health)"
echo "    /health -> ${HEALTH_JSON}"

curl -sf --max-time 5 "${NODEPORT_URL}/" | grep -qi "<!doctype html"
echo "    /       -> 200 HTML"

curl -sf --max-time 5 "${NODEPORT_URL}/tv" | grep -qi "<!doctype html"
echo "    /tv     -> 200 HTML"

curl -sf --max-time 5 "${NODEPORT_URL}/api/event-config" | grep -q '"title"'
echo "    /api/event-config -> 200 JSON"

LAN_INFO="$(curl -sf --max-time 5 "${NODEPORT_URL}/api/lan-info")"
printf '%s' "${LAN_INFO}" | grep -q "${PUBLIC_IP}:${NODEPORT}"
echo "    /api/lan-info -> contains ${PUBLIC_IP}:${NODEPORT}"

curl -sf --max-time 5 "${NODEPORT_URL}/metrics" | grep -q "cycle_racing_active_rooms"
echo "    /metrics -> 200 Prometheus"

ADMIN_STATUS="$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 -X POST "${NODEPORT_URL}/api/admin/event-config" -H 'Content-Type: application/json' -d '{}')"
if [[ "${ADMIN_STATUS}" != "401" && "${ADMIN_STATUS}" != "503" ]]; then
  echo "ERROR: Expected 401/503 from unauthenticated /api/admin/event-config, got ${ADMIN_STATUS}" >&2
  exit 1
fi
echo "    /api/admin/event-config (no token) -> ${ADMIN_STATUS} fail-closed"

echo "==> Deployment complete"
echo "    Image    : ${IMAGE_REF}"
echo "    Manifests: ${K3S_DIR}"
echo "    Secret   : ${SECRET_FILE} (0600, not printed)"
echo "    URL      : http://${PUBLIC_IP}:${NODEPORT}"
echo "    TV URL   : http://${PUBLIC_IP}:${NODEPORT}/tv"
