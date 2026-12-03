#!/bin/bash
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y docker.io caddy unzip curl python3
systemctl enable --now docker
systemctl enable --now amazon-ssm-agent || snap start amazon-ssm-agent || true
install -d -m 700 /opt/skoolharbor /etc/skoolharbor
cat > /etc/docker/daemon.json <<'JSON'
{"log-driver":"json-file","log-opts":{"max-size":"5m","max-file":"2"}}
JSON
systemctl restart docker
cat > /etc/caddy/Caddyfile <<'CADDY'
api.skoolharbor.com {
  encode gzip
  header {
    X-Content-Type-Options nosniff
    Referrer-Policy no-referrer
  }
  reverse_proxy 127.0.0.1:3001
}
CADDY
systemctl enable --now caddy
systemctl reload caddy
curl -fsSL https://awscli.amazonaws.com/awscli-exe-linux-x86_64.zip -o /tmp/skoolharbor-awscli.zip
unzip -q /tmp/skoolharbor-awscli.zip -d /tmp/skoolharbor-awscli
/tmp/skoolharbor-awscli/aws/install
rm -rf /tmp/skoolharbor-awscli /tmp/skoolharbor-awscli.zip
echo ready > /opt/skoolharbor/bootstrap-ready
