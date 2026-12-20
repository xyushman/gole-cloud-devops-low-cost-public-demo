#!/usr/bin/env bash
# One-time setup for the Ubuntu 24.04 EC2 instance. Idempotent: safe to re-run.
#
#   sudo bash scripts/setup-ec2.sh
#   sudo SSH_PUBKEY="ssh-ed25519 AAAA..." bash scripts/setup-ec2.sh   # optional
#
# What it does:
#   1. unattended security upgrades
#   2. 1 GB swap file (only if there is none) — headroom on a 1–2 GB instance
#   3. Docker Engine + compose plugin from Docker's apt repository
#   4. a `deploy` user in the docker group, with an SSH key (from SSH_PUBKEY,
#      or copied from the user running this script)
#   5. SSH hardening drop-in — only once `deploy` has a key
#   6. ufw: inbound 22/80/443 only, outbound 53/80/443 only; fail2ban for sshd
#   7. clones this repository into /opt/gole-api, owned by deploy
#
# It does NOT touch the AWS security group: that is a separate, explicit step
# (docs/security.md, section "Security group").
set -euo pipefail

[ "$(id -u)" -eq 0 ] || { echo "run with sudo: sudo bash scripts/setup-ec2.sh"; exit 1; }

REPO_URL="${REPO_URL:-https://github.com/xyushman/gole-cloud-devops-low-cost-public-demo.git}"
APP_DIR="/opt/gole-api"
DEPLOY_USER="deploy"

export DEBIAN_FRONTEND=noninteractive

echo "== 1/7 base packages and unattended upgrades"
apt-get update -qq
apt-get install -y -qq ca-certificates curl gnupg git ufw fail2ban unattended-upgrades >/dev/null
dpkg-reconfigure -f noninteractive unattended-upgrades >/dev/null 2>&1 || true

echo "== 2/7 swap"
if ! swapon --show | grep -q '/swapfile'; then
  fallocate -l 1G /swapfile || dd if=/dev/zero of=/swapfile bs=1M count=1024 status=none
  chmod 600 /swapfile
  mkswap /swapfile >/dev/null
  swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >>/etc/fstab
  echo "swapfile created"
else
  echo "swap already active"
fi

echo "== 3/7 Docker Engine + compose plugin (Docker apt repository)"
if ! command -v docker >/dev/null 2>&1; then
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
    >/etc/apt/sources.list.d/docker.list
  apt-get update -qq
  apt-get install -y -qq docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin >/dev/null
else
  echo "docker already installed: $(docker --version)"
fi

# Container log rotation at the daemon level as well as per service.
mkdir -p /etc/docker
if [ ! -f /etc/docker/daemon.json ]; then
  cat >/etc/docker/daemon.json <<'JSON'
{
  "log-driver": "json-file",
  "log-opts": { "max-size": "10m", "max-file": "3" }
}
JSON
  systemctl restart docker
fi
systemctl enable --now docker >/dev/null

echo "== 4/7 deploy user"
id -u "$DEPLOY_USER" >/dev/null 2>&1 || useradd --create-home --shell /bin/bash "$DEPLOY_USER"
usermod -aG docker "$DEPLOY_USER"
install -d -m 700 -o "$DEPLOY_USER" -g "$DEPLOY_USER" "/home/$DEPLOY_USER/.ssh"
AK="/home/$DEPLOY_USER/.ssh/authorized_keys"
if [ ! -s "$AK" ]; then
  if [ -n "${SSH_PUBKEY:-}" ]; then
    printf '%s\n' "$SSH_PUBKEY" >"$AK"
  elif [ -n "${SUDO_USER:-}" ] && [ -s "/home/$SUDO_USER/.ssh/authorized_keys" ]; then
    cp "/home/$SUDO_USER/.ssh/authorized_keys" "$AK"
  fi
  chown "$DEPLOY_USER:$DEPLOY_USER" "$AK"
  chmod 600 "$AK"
fi
if [ -s "$AK" ]; then echo "deploy user has $(wc -l <"$AK") SSH key(s)"; else echo "WARNING: deploy user has no SSH key yet — SSH hardening skipped"; fi

echo "== 5/7 SSH hardening"
if [ -s "$AK" ]; then
  cat >/etc/ssh/sshd_config.d/99-gole-hardening.conf <<'CONF'
# Gole API: key-only SSH, deploy user only.
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
PubkeyAuthentication yes
AllowUsers deploy
MaxAuthTries 3
CONF
  if sshd -t; then
    systemctl reload ssh 2>/dev/null || systemctl restart ssh
    echo "sshd: key-only, AllowUsers deploy"
  else
    rm -f /etc/ssh/sshd_config.d/99-gole-hardening.conf
    echo "WARNING: sshd config test failed — hardening file removed, nothing changed"
  fi
fi

echo "== 6/7 firewall and fail2ban"
ufw default deny incoming >/dev/null
ufw default allow outgoing >/dev/null
ufw allow 22/tcp >/dev/null
ufw allow 80/tcp >/dev/null
ufw allow 443/tcp >/dev/null
# Outbound is only what the host itself needs: DNS, HTTP/HTTPS (packages, GHCR,
# Let's Encrypt, container pulls). Containers reach out through Docker's own
# NAT rules, not through these ufw rules.
ufw default deny outgoing >/dev/null
ufw allow out 53 >/dev/null
ufw allow out 80/tcp >/dev/null
ufw allow out 443/tcp >/dev/null
ufw --force enable >/dev/null
systemctl enable --now fail2ban >/dev/null 2>&1 || true
echo "ufw: $(ufw status | head -n1)"

echo "== 7/7 repository in $APP_DIR"
if [ ! -d "$APP_DIR/.git" ]; then
  install -d -o "$DEPLOY_USER" -g "$DEPLOY_USER" "$APP_DIR"
  sudo -u "$DEPLOY_USER" -H git clone "$REPO_URL" "$APP_DIR"
else
  sudo -u "$DEPLOY_USER" -H git -C "$APP_DIR" pull --ff-only
fi
sudo -u "$DEPLOY_USER" -H git -C "$APP_DIR" log -1 --oneline

cat <<'DONE'

Setup complete. Next, as the deploy user:
  cd /opt/gole-api
  cp .env.example .env && nano .env        # DOMAIN, LETSENCRYPT_EMAIL, IMAGE_TAG
  ./scripts/init-tls.sh                    # placeholder cert, then Let's Encrypt
  docker compose -f docker-compose.prod.yml up -d
  docker compose -f docker-compose.prod.yml ps

Then open http://<instance-ip>:3001 through an SSH tunnel to create the
Uptime Kuma admin account:  ssh -L 3001:127.0.0.1:3001 deploy@<host>
DONE
