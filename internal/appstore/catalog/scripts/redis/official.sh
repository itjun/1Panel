#!/bin/sh
# Source: https://redis.io/docs/latest/operate/oss_and_stack/install/install-redis/install-redis-on-linux/
set -eu
export DEBIAN_FRONTEND=noninteractive
. /etc/os-release
apt-get update -y
apt-get install -y curl ca-certificates gpg lsb-release
curl -fsSL https://packages.redis.io/gpg | gpg --dearmor -o /usr/share/keyrings/redis-archive-keyring.gpg
chmod 644 /usr/share/keyrings/redis-archive-keyring.gpg
echo "deb [signed-by=/usr/share/keyrings/redis-archive-keyring.gpg] https://packages.redis.io/deb ${VERSION_CODENAME} main" \
  > /etc/apt/sources.list.d/redis.list
apt-get update -y
apt-get install -y redis
systemctl enable --now redis-server || systemctl enable --now redis || true
redis-server --version
echo "Redis 官方源安装完成"
