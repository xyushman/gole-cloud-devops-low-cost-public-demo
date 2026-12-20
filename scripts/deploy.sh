#!/usr/bin/env bash
# Deploy one image tag on the server.
#
#   scripts/deploy.sh <tag>          e.g. scripts/deploy.sh sha-1a2b3c4
#
# Steps:
#   1. pull <IMAGE_REPO>:<tag>
#   2. remember the tag that is running now in .previous-tag  (the rollback target)
#   3. write IMAGE_TAG=<tag> into .env
#   4. recreate only the api container; nginx, certbot and uptime-kuma keep running
#   5. wait for the container healthcheck (max 90 s)
#      - healthy: record .current-tag, exit 0
#      - not healthy: roll back to the previous tag automatically, exit 1
#
# The image is pulled before anything is touched, so a bad or missing tag
# leaves the running container alone.
set -euo pipefail
. "$(dirname "$0")/lib.sh"

TAG="${1:?usage: deploy.sh <image-tag>}"
IMAGE="${IMAGE_REPO}:${TAG}"
[ -f "$ENV_FILE" ] || { echo "deploy: $ENV_FILE not found (cp .env.example .env on the server)"; exit 1; }

echo "deploy: current tag is $(running_tag || true)"
if ! docker pull "$IMAGE"; then
  echo "deploy: could not pull $IMAGE — nothing changed" >&2
  exit 1
fi

PREV="$(running_tag || true)"
if [ -n "$PREV" ] && [ "$PREV" != "$TAG" ]; then
  printf '%s\n' "$PREV" >"$STATE_DIR/.previous-tag"
fi

set_env IMAGE_TAG "$TAG"
compose up -d --no-deps api

if wait_api_healthy 90; then
  printf '%s\n' "$TAG" >"$STATE_DIR/.current-tag"
  echo "deploy: $TAG is healthy (rollback target: ${PREV:-none})"
else
  echo "deploy: $TAG did not become healthy" >&2
  if [ -n "$PREV" ] && [ "$PREV" != "$TAG" ]; then
    echo "deploy: rolling back to $PREV" >&2
    "$APP_DIR/scripts/rollback.sh" "$PREV" || true
  fi
  exit 1
fi
