#!/bin/sh
set -eu
export DEBIAN_FRONTEND=noninteractive
systemctl stop docker 2>/dev/null || true
apt-get remove -y docker.io || true
apt-get purge -y docker.io || true
echo "docker.io 已卸载"
