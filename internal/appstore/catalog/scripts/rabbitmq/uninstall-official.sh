#!/bin/sh
set -eu
export DEBIAN_FRONTEND=noninteractive
systemctl stop rabbitmq-server 2>/dev/null || true
apt-get remove -y rabbitmq-server || true
apt-get purge -y rabbitmq-server || true
rm -f /etc/apt/sources.list.d/*rabbitmq*.list
apt-get update -y || true
echo "RabbitMQ 官方源安装已卸载"
