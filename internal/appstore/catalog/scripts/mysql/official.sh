#!/bin/sh
# Source: https://dev.mysql.com/doc/refman/8.4/en/linux-installation-apt-repo.html
# APPSTORE_VERSION: 8.0 | 8.4
set -eu
export DEBIAN_FRONTEND=noninteractive
VERSION="${APPSTORE_VERSION:-}"
case "$VERSION" in
  8.0) MYSQL_SERVER_SELECT=mysql-8.0 ;;
  8.4) MYSQL_SERVER_SELECT=mysql-8.4-lts ;;
  *)
    echo "请选择 MySQL 版本（8.0 / 8.4），当前未指定有效版本" >&2
    exit 1
    ;;
esac
. /etc/os-release
ARCH=$(dpkg --print-architecture)
CODENAME="$VERSION_CODENAME"
case "$CODENAME" in
  jammy|noble|bookworm|bullseye|focal) ;;
  *) CODENAME=noble; echo "MySQL apt-config 可能尚未支持 $VERSION_CODENAME，改用 $CODENAME" ;;
esac

# 清掉半截失败留下的坏源，避免污染后续 apt update
rm -f /etc/apt/sources.list.d/mysql.list

apt-get update -y
apt-get install -y wget ca-certificates lsb-release gnupg

TMP=$(mktemp -d)
cd "$TMP"
CFG=mysql-apt-config_0.8.40-1_all.deb
if wget -q "https://dev.mysql.com/get/${CFG}" -O mysql-apt-config.deb; then
  debconf-set-selections <<EOF
mysql-apt-config mysql-apt-config/select-server select $MYSQL_SERVER_SELECT
mysql-apt-config mysql-apt-config/select-product select Ok
mysql-apt-config mysql-apt-config/repo-codename select $CODENAME
EOF
  dpkg -i mysql-apt-config.deb || apt-get install -fy
  if [ -f /etc/apt/sources.list.d/mysql.list ]; then
    sed -i "s/${VERSION_CODENAME}/${CODENAME}/g" /etc/apt/sources.list.d/mysql.list || true
  fi
  wget -q https://repo.mysql.com/RPM-GPG-KEY-mysql-2023 -O - | gpg --dearmor -o /usr/share/keyrings/mysql-2023.gpg || true
  apt-get update -y || {
    echo "官方源更新失败，移除后回退发行版包" >&2
    rm -f /etc/apt/sources.list.d/mysql.list
    apt-get update -y
    apt-get install -y mysql-server
    cd /; rm -rf "$TMP"
    systemctl enable --now mysql || systemctl enable --now mysqld || true
    mysqld --version || mysql --version
    echo "MySQL 回退发行版安装完成 (arch=$ARCH)"
    exit 0
  }
  if ! apt-get install -y mysql-community-server; then
    if ! apt-get install -y mysql-server; then
      echo "官方包安装失败，回退发行版 mysql-server" >&2
      rm -f /etc/apt/sources.list.d/mysql.list
      apt-get update -y
      apt-get install -y mysql-server
    fi
  fi
else
  echo "下载 MySQL apt-config 失败，改用发行版 mysql-server" >&2
  apt-get install -y mysql-server
fi
cd /
rm -rf "$TMP"
systemctl enable --now mysql || systemctl enable --now mysqld || true
mysqld --version || mysql --version
echo "MySQL ${VERSION} 官方/可用源安装完成 (arch=$ARCH)"
