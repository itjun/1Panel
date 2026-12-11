#!/bin/sh
set -eu
export DEBIAN_FRONTEND=noninteractive
apt-get remove -y nodejs || true
apt-get purge -y nodejs || true
rm -f /etc/apt/sources.list.d/nodesource*.list
apt-get update -y || true
echo "NodeSource Node.js 已卸载"
