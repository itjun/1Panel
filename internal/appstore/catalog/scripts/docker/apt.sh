#!/bin/sh
# Source: Debian/Ubuntu archive package docker.io
set -eu
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y docker.io
systemctl enable --now docker || true
docker version || true
echo "docker.io 安装完成"
