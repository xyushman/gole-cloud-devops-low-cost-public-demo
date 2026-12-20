# IAM — who can do what

There are three identities in this deployment. None of them has an AWS access
key, and no AWS credential is stored in GitHub.

| Identity | Type | Can do | Cannot do |
|---|---|---|---|
| **GitHub Actions deploy** | SSH key only (GitHub Secrets, `production` environment) | `ssh deploy@<host>` with a pinned host key, then `scripts/deploy.sh <tag>` / `scripts/rollback.sh` | call any AWS API (no IAM user, no role, no keys) |
| **EC2 instance role** `gole-api-instance` | IAM role on the instance profile (`instance-trust-policy.json` + `instance-role-policy.json`) | Session Manager messages only (shell via SSM if you install the agent) | S3, ECR, CloudWatch, EC2, IAM — nothing else |
| **Human operator** (optional, break-glass) | IAM role/user with `operator-policy.json` | describe the instance, reboot it, start/end SSM sessions on it | change security groups, IAM, DNS, or anything else |

The **deploy user is an OS user** on the instance (`deploy`, in the `docker`
group), created by `scripts/setup-ec2.sh`. It is not an IAM user. Its SSH key
is the only credential CI holds.

## Why no AWS credentials in GitHub

`docker-compose.prod.yml` pulls the image from GHCR, and the host needs no AWS
API access to run. So CI deploys over SSH and never calls AWS. A leaked
`DEPLOY_SSH_KEY` gives an attacker a shell on one single-purpose host (which is
root-equivalent through the `docker` group — stated as a limit) and nothing in
the AWS account. Protect it with the `production` environment (required
reviewers) and rotate the key if it leaks.

## GitHub token permissions (in `.github/workflows/ci-cd.yml`)

- Workflow default: `contents: read` only.
- `build` job adds `packages: write` to push the image to GHCR — nothing else.
- `deploy` job has no `permissions:` block, so it keeps `contents: read`.

## Setup (once, by the account admin)

Replace `ACCOUNT_ID` and `INSTANCE_ID` in `operator-policy.json` first.

```sh
# 1. Instance role: trust policy, inline policy, instance profile
aws iam create-role --role-name gole-api-instance \
  --assume-role-policy-document file://iam/instance-trust-policy.json
aws iam put-role-policy --role-name gole-api-instance \
  --policy-name session-manager-only \
  --policy-document file://iam/instance-role-policy.json
aws iam create-instance-profile --instance-profile-name gole-api-instance
aws iam add-role-to-instance-profile --instance-profile-name gole-api-instance \
  --role-name gole-api-instance
aws ec2 associate-iam-instance-profile --instance-id INSTANCE_ID \
  --iam-instance-profile Name=gole-api-instance

# 2. Optional break-glass operator policy (attach to a human role, not CI)
aws iam create-policy --policy-name gole-api-operator \
  --policy-document file://iam/operator-policy.json

# 3. Confirm CI has no AWS identity: there should be no CI IAM user and no
#    access key on any human user you did not create yourself
aws iam list-users --query 'Users[].UserName'
```

## What is deliberately not granted

- No `ec2:*` on the instance role, no `iam:PassRole`, no S3, no ECR, no
  CloudWatch Logs (container logs stay on the host with rotation).
- No security-group or IAM permissions on the operator policy: those are
  console/admin actions with MFA, not day-to-day operations.
- No long-lived AWS access keys anywhere — not on the server, not in GitHub.
