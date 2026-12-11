#!/bin/sh
# Source: Debian/Ubuntu redis-server
set -eu
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y redis-server
systemctl enable --now redis-server || true
redis-server --version
echo "redis-server APT 安装完成"
