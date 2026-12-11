#!/bin/sh
# Source: https://github.com/nodesource/distributions
# APPSTORE_VERSION: 18 | 20 | 22
set -eu
export DEBIAN_FRONTEND=noninteractive
VERSION="${APPSTORE_VERSION:-}"
case "$VERSION" in
  18|20|22) ;;
  *)
    echo "请选择 Node.js 版本（18 / 20 / 22），当前未指定有效版本" >&2
    exit 1
    ;;
esac
apt-get update -y
apt-get install -y ca-certificates curl gnupg
curl -fsSL "https://deb.nodesource.com/setup_${VERSION}.x" | bash -
apt-get install -y nodejs
node --version
npm --version
echo "Node.js ${VERSION} (NodeSource) 安装完成"
