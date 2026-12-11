#!/bin/sh
set -eu
export DEBIAN_FRONTEND=noninteractive
apt-get remove -y nodejs npm || true
apt-get purge -y nodejs npm || true
echo "nodejs / npm APT 已卸载"
