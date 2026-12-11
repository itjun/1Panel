#!/bin/sh
set -eu
export DEBIAN_FRONTEND=noninteractive
systemctl stop emqx 2>/dev/null || true
apt-get remove -y emqx || true
apt-get purge -y emqx || true
rm -f /etc/apt/sources.list.d/*emqx*.list
apt-get update -y || true
echo "EMQX 官方源安装已卸载"
