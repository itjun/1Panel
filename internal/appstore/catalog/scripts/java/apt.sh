#!/bin/sh
# Source: Debian/Ubuntu openjdk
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
PKG="openjdk-${VERSION}-jdk"
apt-get update -y
apt-get install -y "$PKG"
java -version
echo "OpenJDK ${VERSION} APT 安装完成（$PKG）"
