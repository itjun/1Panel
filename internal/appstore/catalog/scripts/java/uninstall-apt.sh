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
PKG="openjdk-${VERSION}-jdk"
apt-get remove -y "$PKG" || true
apt-get purge -y "$PKG" || true
echo "OpenJDK ${VERSION} 已卸载（$PKG）"
