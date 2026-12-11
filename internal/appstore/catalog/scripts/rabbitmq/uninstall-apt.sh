#!/bin/sh
set -eu
export DEBIAN_FRONTEND=noninteractive
systemctl stop rabbitmq-server 2>/dev/null || true
apt-get remove -y rabbitmq-server || true
apt-get purge -y rabbitmq-server || true
echo "rabbitmq-server APT 已卸载"
