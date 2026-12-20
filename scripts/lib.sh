# Shared helpers for the deploy scripts. Source it; do not run it.
# shellcheck shell=bash
#
# Everything can be overridden from the environment so the rollback drill
# (scripts/rollback-drill.sh) can run the real deploy.sh / rollback.sh against
# a local registry and a throwaway compose file:
#   APP_DIR, STATE_DIR, PROD_FILE, ENV_FILE, IMAGE_REPO

APP_DIR="${APP_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
STATE_DIR="${STATE_DIR:-$APP_DIR}"
PROD_FILE="${PROD_FILE:-$APP_DIR/docker-compose.prod.yml}"
ENV_FILE="${ENV_FILE:-$APP_DIR/.env}"
IMAGE_REPO="${IMAGE_REPO:-ghcr.io/xyushman/gole-converter-api}"

# docker compose against the production file and the server's .env.
compose() {
  docker compose -f "$PROD_FILE" --env-file "$ENV_FILE" "$@"
}

# set_env KEY VALUE — rewrite KEY=VALUE in .env (portable: GNU and BSD sed).
set_env() {
  local key="$1" value="$2" tmp
  tmp="$(mktemp)"
  if grep -q "^${key}=" "$ENV_FILE"; then
    sed "s|^${key}=.*|${key}=${value}|" "$ENV_FILE" >"$tmp"
  else
    cat "$ENV_FILE" >"$tmp"
    printf '%s=%s\n' "$key" "$value" >>"$tmp"
  fi
  mv "$tmp" "$ENV_FILE"
}

# wait_api_healthy [seconds] — poll the api container's Docker healthcheck.
# Returns 0 as soon as it is "healthy"; 1 if it exits, dies or times out.
wait_api_healthy() {
  local timeout="${1:-90}" waited=0 cid status
  cid="$(compose ps -q api 2>/dev/null | head -n1 || true)"
  if [ -z "$cid" ]; then
    echo "wait_api_healthy: no api container" >&2
    return 1
  fi
  while [ "$waited" -lt "$timeout" ]; do
    status="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$cid" 2>/dev/null || echo missing)"
    case "$status" in
      healthy) return 0 ;;
      unhealthy | exited | dead | missing)
        echo "wait_api_healthy: container is $status after ${waited}s" >&2
        return 1
        ;;
    esac
    sleep 2
    waited=$((waited + 2))
  done
  echo "wait_api_healthy: still '$status' after ${timeout}s" >&2
  return 1
}

# The tag of the api container that is running right now (empty if none).
running_tag() {
  local cid
  cid="$(compose ps -q api 2>/dev/null | head -n1 || true)"
  [ -n "$cid" ] || return 0
  docker inspect -f '{{.Config.Image}}' "$cid" 2>/dev/null | sed 's/.*://'
}
