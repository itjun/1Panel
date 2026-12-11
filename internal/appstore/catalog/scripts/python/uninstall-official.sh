#!/bin/sh
# APPSTORE_VERSION: 3.10 | 3.11 | 3.12 | 3.13
set -eu
export DEBIAN_FRONTEND=noninteractive
VERSION="${APPSTORE_VERSION:-}"
case "$VERSION" in
  3.10|3.11|3.12|3.13) ;;
  *)
    echo "请选择要卸载的 Python 版本（3.10 / 3.11 / 3.12 / 3.13）" >&2
    exit 1
    ;;
esac
. /etc/os-release
if [ "$ID" = "ubuntu" ]; then
  apt-get remove -y "python${VERSION}" "python${VERSION}-venv" "python${VERSION}-dev" || true
  apt-get purge -y "python${VERSION}" "python${VERSION}-venv" "python${VERSION}-dev" || true
else
  echo "非 Ubuntu，跳过 deadsnakes 包卸载"
fi
echo "Python ${VERSION} 官方通道相关包已卸载"
