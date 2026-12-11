#!/bin/sh
# Source: https://go.dev/doc/install
# APPSTORE_VERSION: 完整版本号，如 1.23.6
set -eu
export DEBIAN_FRONTEND=noninteractive
VERSION="${APPSTORE_VERSION:-}"
case "$VERSION" in
  1.24.13|1.25.14|1.26.12|1.27.5) ;;
  *)
    echo "请选择 Go 版本，当前未指定有效版本: ${VERSION:-空}" >&2
    exit 1
    ;;
esac
ARCH=$(uname -m)
case "$ARCH" in
  x86_64) GOARCH=amd64 ;;
  aarch64|arm64) GOARCH=arm64 ;;
  *) echo "不支持的架构: $ARCH" >&2; exit 1 ;;
esac
apt-get update -y
apt-get install -y curl ca-certificates
TMP=$(mktemp -d)
cd "$TMP"
# 国内可走代理镜像；失败再回官方
if ! curl -fsSL --connect-timeout 20 --max-time 300 "https://golang.google.cn/dl/go${VERSION}.linux-${GOARCH}.tar.gz" -o go.tgz; then
  curl -fsSL --connect-timeout 20 --max-time 300 "https://go.dev/dl/go${VERSION}.linux-${GOARCH}.tar.gz" -o go.tgz
fi
rm -rf /usr/local/go
tar -C /usr/local -xzf go.tgz
cd /
rm -rf "$TMP"
if ! grep -q '/usr/local/go/bin' /etc/profile.d/go.sh 2>/dev/null; then
  echo 'export PATH=$PATH:/usr/local/go/bin' > /etc/profile.d/go.sh
fi
export PATH="/usr/local/go/bin:$PATH"
go version
echo "Go ${VERSION} 官方 tarball 安装完成"
