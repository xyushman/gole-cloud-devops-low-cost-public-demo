# Rollback — back to the previous image tag in under 5 minutes

The API container is the only thing a deploy changes. nginx, certbot and Uptime Kuma
keep running, so a rollback is: put the previous image tag back into `.env`, recreate the
`api` container, wait for its healthcheck. The previous image is already on the host —
it was the last one running — so there is nothing to build and nothing to download.

**Measured (local rollback drill, 20 Dec 2026): 7 seconds** from `rollback.sh` start to a
healthy container and a `200` from `/health`. Limit: 300 s.

## Option A — one command on the host (fastest)

```sh
ssh deploy@<host>
cd /opt/gole-api
./scripts/rollback.sh            # back to the tag in .previous-tag (the last good one)
# or, to a specific tag from the list it prints:
./scripts/rollback.sh sha-1a2b3c4
```

What the script does, in order:

1. Reads the target tag: the argument, or `.previous-tag` (written by `deploy.sh` before
   every deploy).
2. `docker pull <repo>:<tag>` — best effort; a local image is enough.
3. Rewrites `IMAGE_TAG=<tag>` in `.env` (in place, via `mktemp`, so a failed write leaves
   the old `.env` intact).
4. `docker compose -f docker-compose.prod.yml up -d --no-deps api` — recreates the `api`
   container only.
5. Polls the container's Docker healthcheck every 2 s for up to 90 s. On `healthy` it
   records `.current-tag` and exits 0; otherwise it exits 1 and leaves the error visible.

Check it yourself:

```sh
docker compose -f docker-compose.prod.yml ps          # api "Up … (healthy)"
curl -fsS https://$DOMAIN/health                      # {"status":"ok",...}
cat .current-tag .previous-tag
```

If the box is unreachable, or you want it done from the browser:
**GitHub → Actions → ci-cd → Run workflow → `rollback_tag: sha-1a2b3c4`** runs the
`rollback` job: ssh to the host, `scripts/rollback.sh <tag>`, then the same TLS smoke
test (`/health` + one conversion). It is the same script, so it cannot do anything the
SSH command could not.

## Option B — by hand (if the scripts are gone)

```sh
cd /opt/gole-api
docker images ghcr.io/xyushman/gole-converter-api          # find the previous tag
sed -i 's/^IMAGE_TAG=.*/IMAGE_TAG=sha-1a2b3c4/' .env        # the tag that last worked
docker compose -f docker-compose.prod.yml up -d --no-deps api
docker inspect -f '{{.State.Health.Status}}' "$(docker compose -f docker-compose.prod.yml ps -q api)"
curl -fsS https://$DOMAIN/health
```

## Automatic rollback (no human in the loop)

- **`deploy.sh`**: if the new tag is not `healthy` within 90 s, it runs
  `scripts/rollback.sh <previous tag>` itself and exits 1.
- **CI `deploy` job**: if the TLS smoke test after `deploy.sh` fails, the
  "Roll back on failure" step runs `scripts/rollback.sh` on the host and fails the job.

## Rollback drill — what was actually run

`bash scripts/rollback-drill.sh` (also run in CI) uses the **real** `scripts/deploy.sh`
and `scripts/rollback.sh` against a throwaway local registry and compose file
(`tests/drill/`):

1. Build `drill-good` (the real API) and `drill-bad` (same image, `/health` answers 503
   — a deployed-but-broken release).
2. `deploy.sh drill-good` → healthy.
3. `deploy.sh drill-bad` → the healthcheck fails → `deploy.sh` rolls back automatically
   and exits 1. **Measured: 26 s** end to end, container back on `drill-good`, `/health`
   200.
4. Put `drill-bad` in place by hand (as if the health gate had been skipped), confirm
   `/health` answers 503, then time `rollback.sh`. **Measured: 7 s** to `drill-good`
   healthy and `/health` 200.

Result file: [`results/rollback-drill.json`](../results/rollback-drill.json).

```json
{
  "deployGoodSeconds": 7,
  "badDeploySeconds": 26,
  "badDeployExitCode": 1,
  "autoRollbackTo": "drill-good",
  "healthBeforeManualRollback": 503,
  "manualRollbackSeconds": 7,
  "manualRollbackTo": "drill-good",
  "manualRollbackLimitSeconds": 300,
  "verdict": "PASS"
}
```

## Why it is fast (and when it would not be)

| Step | Time | Why |
|---|---|---|
| pull | ~0–2 s | the previous image is already local; a pull is a no-op or a few layers |
| recreate `api` only | 1–2 s | `--no-deps` leaves nginx, certbot, Uptime Kuma untouched; the container is a single Node process |
| healthcheck | 3–6 s | Docker healthcheck every 5 s in the drill (30 s in production); `start_period` 5 s in production, 3 s in the drill |
| **total** | **7 s measured** | well under 300 s |

If the previous image had been pruned (`docker image prune -a`) the pull adds a few
seconds. If the host itself is broken, rollback does not apply: create a new instance
with `scripts/setup-ec2.sh`, `scripts/init-tls.sh`, then `scripts/deploy.sh <good tag>`.

## Limits

- The drill runs on Docker Desktop (Linux containers) on Windows 11; timings on a real
  t4g.small were not measured. The drill's healthcheck interval is 5 s, production's is
  30 s, so a real production rollback can take up to ~25 s longer — still far below 5 min.
- Only the `api` container is rolled back. Configuration changes to nginx, compose or the
  host are rolled back with `git` on the server (`git log`, `git checkout <commit> -- …`,
  then `docker compose up -d`).
- The database-free design is what makes this simple: there are no migrations to undo.
