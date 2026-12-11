#!/bin/sh
set -eu
export DEBIAN_FRONTEND=noninteractive
systemctl stop mysql 2>/dev/null || true
apt-get remove -y mysql-server mysql-client mysql-common || true
apt-get purge -y mysql-server mysql-client mysql-common || true
echo "mysql-server APT 已卸载"
