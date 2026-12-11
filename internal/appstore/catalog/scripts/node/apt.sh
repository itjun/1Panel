#!/bin/sh
# Source: Debian/Ubuntu nodejs npm
set -eu
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y nodejs npm
node --version || true
npm --version || true
echo "nodejs/npm APT 安装完成"
