# VPS Provisioning Status

**VPS:** Contabo, IP: 213.199.46.25, OS: Ubuntu 26.04.1 LTS, User: iea-deploy
**SSH Access:** Confirmed (key: C:\Users\Gackstone_Baraka\.ssh\iea_deploy_ed25519)

## Current State

### Successfully Completed
- [x] SSH access confirmed as iea-deploy user
- [x] Python 3.14.4 available
- [x] Virtual environment created at ~/venv with pip access
- [x] Packages installed in venv: fastapi, uvicorn, python-dotenv
- [x] Nginx 1.28.3 already installed and running (default config)
- [x] nginx service is active and running

### Partially Completed
- [ ] Python packages in system directories (permission restricted)
  - Workaround: Using virtual environment at ~/venv
  - System Python packages require root access
- [ ] Firewall configuration (UFW)
  - iptables requires root; iea-deploy cannot modify
  - Nginx default listen on port 80 is active
- [ ] Wine installation
  - Not available via pip; requires system packages/apt
  - Requires root access for apt-get
  - Will need wine-stable from Ubuntu repos or WineHQ PPA
- [ ] MT5 installation under Wine
  - Requires broker MT5 installer
  - Requires demo account credentials (not to be requested in chat)
  - Will need WINEPREFIX per account, Xvfb for headless
- [ ] Bridge process configuration
  - Requires per-account independent Wine prefixes
  - Unique loopback ports per account
  - Python engine bridge integration
- [ ] TLS/HTTPS configuration
  - Nginx currently listening on port 80 (HTTP)
  - TLS certificate needs to be obtained and configured
  - Caddy or Nginx with SSL certs for HTTPS
- [ ] Systemd services
  - institutional-ea-engine@.service
  - institutional-ea-bridge@.service
  - institutional-ea-mt5@.service
  - Not yet installed
- [ ] Restricted sudoers configuration
  - iea-deploy cannot use sudo
  - Need: `iea-deploy ALL=(root) /usr/local/sbin/iea-deploy-bootstrap`
  - Requires root to modify /etc/sudoers
- [ ] Protected environment files
  - /etc/institutional-ea/api.env (root-owned)
  - VPS_API_KEY secret (not to be pasted in chat/logs)
  - Currently cannot create root-owned files as iea-deploy

### Not Started / Blocked
- [ ] Wine + MT5 installation
  - Blocked: requires root apt-get or manual .deb installation
  - Blocked: broker demo account credentials (not to be requested in chat)
  - Blocked: WINEPREFIX per account setup
  - Blocked: Xvfb/headless display configuration
- [ ] Per-account Linux service identities
  - Blocked: requires root user creation and directory setup
- [ ] MT5 bridge process per account
  - Blocked: requires Wine + MT5 first
- [ ] API key generation and secret management
  - Blocked: /etc/institutional-ea/api.env requires root
  - VPS_ENGINE_API_KEY cannot be written as iea-deploy
- [ ] UFW firewall rules
  - Blocked: requires root
  - Current state: Nginx on port 80, no explicit firewall rules configured via ufw
- [ ] HTTPS/TLS termination
  - Blocked: requires TLS cert acquisition (Let's Encrypt/Certbot)
  - Nginx currently HTTP only on port 80
- [ ] Root-owned provisioning script
  - /usr/local/sbin/iea-deploy-bootstrap needs to be root-owned
  - Cannot create/modify as iea-deploy
  - Will need: `tee /usr/local/sbin/iea-deploy-bootstrap` as root
- [ ] Sudoers configuration
  - `visudo` requires root
  - Desired: `iea-deploy ALL=(root) /usr/local/sbin/iea-deploy-bootstrap`
  - Currently cannot modify /etc/sudoers

## Installed Components
- Python 3.14.4
- venv at ~/venv with: fastapi, uvicorn, python-dotenv
- nginx (running on port 80, default config)
- OpenSSH server (port 22, key-based auth)

## Required Root Actions (not executable as iea-deploy)
1. `sudo add-apt-repository ppa:wine-wine-doctor/wine-stable`
2. `sudo apt-get update && sudo apt-get install -y wine-stable`
3. `sudo /usr/local/sbin/iea-deploy-bootstrap` (the provisioning script)
3. `sudo visudo` to configure: `iea-deploy ALL=(root) /usr/local/sbin/iea-deploy.bootstrap`
4. `sudo tee /etc/institutional-ea/api.env` with VPS_API_KEY
5. `sudo ln -s /etc/nginx/sites-available/institutionea.conf /etc/nginx/sites-enabled/`
6. `sudo systemctl enable --now institutional-ea-engine@1.service` etc.
7. `sudo certbot --nginx -d api.institutionalea.com`
8. `sudo ufw allow 22/tcp && sudo ufw allow 80/tcp && sudo ufw allow 443/tcp`

## Provisioning Script Outline (to be root-owned)
```bash
#!/bin/bash
# /usr/local/sbin/iea-deploy-bootstrap
# Idempotent provisioning script for Institutional EA VPS

set -euo pipefail

LOG="/var/log/institutional-ea/provisioning.log"
exec > >(tee -a "$LOG") 2>&1
echo "=== Provisioning started at $(date) ==="

# 1. Install Wine and dependencies
apt-get update
apt-get install -y --no-install-recommends wine-stable wine-gecko wine-mono

# 2. Create per-account service users
# ... create iea_account_1, iea_account_2 etc.

# 3. Set up Wine prefixes per account
# WINEPREFIX=~iea_account_1/.wine wineboot

# 4. Install MT5 under Wine for each account
# ... broker demo installer

# 5. Configure Xvfb for headless execution
# apt-get install -y xvfb
# Xvfb :99 -screen 0 1024x768x24 &

# 5. Install bridge process per account
# ... compile/configure bridge

# 6. Install and configure systemd services
# ... cp systemd templates /etc/systemd/system/
# ... systemctl daemon-reload
# ... systemctl enable --now institutional-ea-engine@1.service

# 7. Install and configure nginx reverse proxy
# ... copy nginx config
# ... systemctl restart nginx

# 8. Generate API key and secure environment
# ... openssl rand -hex 32 > /etc/institutional-ea/api.env
# ... chmod 640 /etc/institutional-ea/api.env
# ... chown root:root /etc/institutional-ea/api.env

# 9. Configure firewall (iptables/nft)
# ... nftables rules for ports 80, 443, and internal bridge ports

# 10. Set up systemd health monitoring
# ... systemd timer for service health checks

echo "=== Provisioning completed at $(date) ==="