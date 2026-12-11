#!/bin/sh
# Source: https://bun.sh/docs/installation
# APPSTORE_VERSION: 如 1.2.5
set -eu
VERSION="${APPSTORE_VERSION:-}"
case "$VERSION" in
  1.1.45|1.2.5|1.2.21) ;;
  *)
    echo "请选择 Bun 版本，当前未指定有效版本: ${VERSION:-空}" >&2
    exit 1
    ;;
esac
export PATH="$HOME/.bun/bin:$PATH"
if command -v bun >/dev/null 2>&1; then
  cur=$(bun --version 2>/dev/null || true)
  if [ "$cur" = "$VERSION" ]; then
    echo "Bun ${VERSION} 已安装，跳过"
    exit 0
  fi
  echo "已安装 Bun ${cur}，将覆盖为 ${VERSION}"
fi

export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y unzip curl ca-certificates

ARCH=$(uname -m)
case "$ARCH" in
  x86_64) BUN_ARCH=x64 ;;
  aarch64|arm64) BUN_ARCH=aarch64 ;;
  *) echo "不支持的架构: $ARCH" >&2; exit 1 ;;
esac

ASSET="bun-linux-${BUN_ARCH}.zip"
TMP=$(mktemp -d)
cd "$TMP"
ZIP=bun.zip

fetch() {
  url="$1"
  echo "尝试下载: $url"
  curl -fL --connect-timeout 20 --max-time 600 -C - "$url" -o "$ZIP"
}

ok=0
for url in \
  "https://npmmirror.com/mirrors/bun/bun-v${VERSION}/${ASSET}" \
  "https://github.com/oven-sh/bun/releases/download/bun-v${VERSION}/${ASSET}"
do
  rm -f "$ZIP"
  if fetch "$url"; then
    ok=1
    break
  fi
done

if [ "$ok" != 1 ]; then
  echo "下载 Bun ${VERSION} 失败" >&2
  exit 1
fi

unzip -q "$ZIP"
mkdir -p "$HOME/.bun/bin"
install -m 755 "bun-linux-${BUN_ARCH}/bun" "$HOME/.bun/bin/bun"
cd /
rm -rf "$TMP"

if [ -d /etc/profile.d ]; then
  echo 'export PATH="$HOME/.bun/bin:$PATH"' > /etc/profile.d/bun.sh
fi

export PATH="$HOME/.bun/bin:$PATH"
bun --version
echo "Bun ${VERSION} 官方安装完成"
