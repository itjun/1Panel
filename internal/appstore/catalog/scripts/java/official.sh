#!/bin/sh
# Source: https://adoptium.net/installation/linux/
# APPSTORE_VERSION: 8 | 11 | 17 | 21
set -eu
export DEBIAN_FRONTEND=noninteractive
VERSION="${APPSTORE_VERSION:-}"
case "$VERSION" in
  8|11|17|21) ;;
  *)
    echo "请选择 Java 版本（8 / 11 / 17 / 21），当前未指定有效版本" >&2
    exit 1
    ;;
esac
PKG="temurin-${VERSION}-jdk"
apt-get update -y
apt-get install -y wget apt-transport-https gnupg
wget -qO - https://packages.adoptium.net/artifactory/api/gpg/key/public | gpg --dearmor -o /usr/share/keyrings/adoptium.gpg
. /etc/os-release
echo "deb [signed-by=/usr/share/keyrings/adoptium.gpg] https://packages.adoptium.net/artifactory/deb ${VERSION_CODENAME} main" \
  > /etc/apt/sources.list.d/adoptium.list
apt-get update -y
apt-get install -y "$PKG"
java -version
echo "Temurin ${VERSION} 安装完成（$PKG）"
