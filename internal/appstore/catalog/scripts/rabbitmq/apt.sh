#!/bin/sh
# Source: Debian/Ubuntu rabbitmq-server
set -eu
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y rabbitmq-server
systemctl enable --now rabbitmq-server || true
rabbitmqctl version || true
echo "rabbitmq-server APT 安装完成"
