#!/usr/bin/env bash
# Roll the API back to a previous image tag. Under a minute when the image is
# already on the host (it is — it was the last one running).
#
#   scripts/rollback.sh              back to the tag that ran before the last deploy
#   scripts/rollback.sh sha-1a2b3c4  back to a specific tag (see: docker images)
#
# Steps: write IMAGE_TAG into .env, recreate the api container, wait for its
# healthcheck (max 90 s). The pull is best-effort: a local image is enough.
set -euo pipefail
. "$(dirname "$0")/lib.sh"

[ -f "$ENV_FILE" ] || { echo "rollback: $ENV_FILE not found"; exit 1; }

TARGET="${1:-}"
if [ -z "$TARGET" ]; then
  TARGET="$(cat "$STATE_DIR/.previous-tag" 2>/dev/null || true)"
fi
if [ -z "$TARGET" ]; then
  echo "rollback: no tag given and no .previous-tag recorded" >&2
  echo "rollback: tags on this host:" >&2
  docker images --format '  {{.Tag}}  {{.CreatedSince}}' "${IMAGE_REPO}" >&2 || true
  exit 1
fi

CURRENT="$(running_tag || true)"
echo "rollback: ${CURRENT:-none} -> $TARGET"
docker pull "${IMAGE_REPO}:${TARGET}" >/dev/null 2>&1 || true   # a local image is enough
set_env IMAGE_TAG "$TARGET"
compose up -d --no-deps api

if wait_api_healthy 90; then
  # Remember what we rolled back from (for the record; .previous-tag stays the
  # rollback target so running rollback.sh again is idempotent).
  if [ -n "$CURRENT" ] && [ "$CURRENT" != "$TARGET" ]; then
    printf '%s\n' "$CURRENT" >"$STATE_DIR/.rolled-back-from"
  fi
  printf '%s\n' "$TARGET" >"$STATE_DIR/.current-tag"
  echo "rollback: now running $TARGET (healthy)"
else
  echo "rollback: $TARGET did not become healthy either" >&2
  exit 1
fi
