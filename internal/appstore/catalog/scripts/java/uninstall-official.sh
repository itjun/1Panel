#!/bin/sh
set -eu
export DEBIAN_FRONTEND=noninteractive
VERSION="${APPSTORE_VERSION:-}"
case "$VERSION" in
  8|11|17|21) ;;
  *)
    echo "请选择要卸载的 Java 版本（8 / 11 / 17 / 21）" >&2
    exit 1
    ;;
esac
PKG="temurin-${VERSION}-jdk"
apt-get remove -y "$PKG" || true
apt-get purge -y "$PKG" || true
# 若已无任何 Temurin JDK，再清理源
if ! dpkg-query -W 'temurin-*-jdk' >/dev/null 2>&1; then
  rm -f /etc/apt/sources.list.d/adoptium*.list /usr/share/keyrings/adoptium.gpg
  apt-get update -y || true
fi
echo "Temurin ${VERSION} 已卸载（$PKG）"
