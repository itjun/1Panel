#!/bin/sh
set -eu
export DEBIAN_FRONTEND=noninteractive
systemctl stop redis-server 2>/dev/null || true
apt-get remove -y redis-server redis-tools || true
apt-get purge -y redis-server redis-tools || true
echo "redis-server APT 已卸载"
