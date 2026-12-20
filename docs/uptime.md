# Uptime monitoring and alerts

Two monitors, on purpose:

| Where | What | Covers |
|---|---|---|
| **Uptime Kuma 2.5.13** on the EC2 instance (`127.0.0.1:3001`, loopback only) | HTTPS keyword check of `https://$DOMAIN/health` every 60 s, 2 retries, certificate-expiry notification at 30 days | the API, nginx, TLS, the container |
| **GitHub Actions** `.github/workflows/uptime-watch.yml` | `curl https://$DOMAIN/health` every 15 minutes from GitHub's runners (3 attempts, 20 s apart) | the whole instance being down — Uptime Kuma dies with it |

Self-hosted monitoring alone has one hole: if the instance stops, the monitor stops
silently. The GitHub scheduled workflow is the dead-man's switch for that case. Both
need the repository variable `DOMAIN` to be set; without it the workflow job is skipped.

## Where alerts go

- **Uptime Kuma → Notification**: email over SMTP to an on-call alias (for example a
  Google Group or a shared mailbox), or a chat webhook (Slack/Discord/Telegram
  incoming webhook) if the team lives in chat. Either is configured in the Uptime Kuma
  UI; the SMTP password or webhook URL is stored in the `uptime-kuma-data` volume and
  never in this repository.
- **GitHub** → when the `uptime-watch` workflow fails, GitHub sends a workflow-failure
  email to the repository owner (Settings → Notifications). That covers the case where
  the instance is down and Uptime Kuma cannot send anything.

Decision: **email to an on-call alias is the primary channel** (works for a solo
maintainer with a mail filter; no extra account), **chat webhook optional**, and the
GitHub workflow failure email is the backstop for total instance loss.

## One-time setup on the server (operator)

```sh
# 1. Open the Kuma UI through an SSH tunnel — never expose port 3001
ssh -L 3001:127.0.0.1:3001 deploy@<host>
#    then open http://localhost:3001 and create the admin account

# 2. Add a monitor
#    Type: HTTP(s) - Keyword      Friendly name: gole-api health
#    URL: https://<DOMAIN>/health  Keyword: "ok"   Heartbeat interval: 60 s
#    Retries: 2                   Accepted status codes: 200
#    (optional) Certificate expiry notification: 30 days

# 3. Add a notification
#    Settings -> Notifications -> Setup Notification -> Email (SMTP) or Webhook
#    Test it, then attach it to the monitor.

# 4. In GitHub: Settings -> Secrets and variables -> Actions -> Variables
#    DOMAIN = <DOMAIN>          (also used by the deploy smoke test)
#    DEPLOY_ENABLED = true      (once the host exists)
```

## What "healthy" means

`GET /health` is answered by the API container itself (not by nginx alone):

```json
{ "status": "ok", "service": "gole-converter-api", "version": "1.0.0",
  "core": "1.0.0", "uptimeSeconds": 36 }
```

The keyword monitor looks for `"ok"`, so an nginx 502/504, a broken TLS certificate, a
container restart loop, or a wrong `core` field all turn the monitor red. `/health` is
deliberately **not** rate-limited, so monitoring traffic is never counted against the
30 req/min per-IP limit (the 25 health checks during the burst test all returned 200).

## What is measured vs not

- **measured**: Uptime Kuma 2.5.13-slim starts in the production compose stack, answers
  on `127.0.0.1:3001` (HTTP 302 → setup page), passes its container healthcheck, uses
  ~103 MiB idle (`results/prod-local-test.json`); `/health` returns 200 during a rate-limit
  burst.
- **not run**: creating the monitor and sending a real alert (needs the domain, the SMTP
  credentials and the tunnel).
