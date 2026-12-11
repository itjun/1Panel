#!/bin/sh
set -eu
export DEBIAN_FRONTEND=noninteractive
systemctl stop elasticsearch 2>/dev/null || true
apt-get remove -y elasticsearch || true
apt-get purge -y elasticsearch || true
rm -f /etc/apt/sources.list.d/elastic*.list
apt-get update -y || true
echo "Elasticsearch 官方源安装已卸载"
