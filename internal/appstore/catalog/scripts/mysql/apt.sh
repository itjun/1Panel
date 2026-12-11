#!/bin/sh
# Source: Debian/Ubuntu mysql-server
set -eu
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y mysql-server
systemctl enable --now mysql || systemctl enable --now mysqld || true
mysqld --version || mysql --version
echo "mysql-server APT 安装完成"
