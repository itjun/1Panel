#!/bin/sh
set -eu
export DEBIAN_FRONTEND=noninteractive
systemctl stop redis-server 2>/dev/null || true
apt-get remove -y redis-server redis-tools || true
apt-get purge -y redis-server redis-tools || true
rm -f /etc/apt/sources.list.d/redis*.list
apt-get update -y || true
echo "Redis 官方源安装已卸载"
