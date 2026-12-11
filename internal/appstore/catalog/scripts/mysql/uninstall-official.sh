#!/bin/sh
set -eu
export DEBIAN_FRONTEND=noninteractive
systemctl stop mysql 2>/dev/null || true
apt-get remove -y mysql-community-server mysql-community-client mysql-client mysql-common || true
apt-get purge -y mysql-community-server mysql-community-client mysql-client mysql-common || true
rm -f /etc/apt/sources.list.d/mysql*.list
apt-get update -y || true
echo "MySQL 官方源安装已卸载"
