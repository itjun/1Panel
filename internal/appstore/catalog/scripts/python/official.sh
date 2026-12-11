#!/bin/sh
# Source: https://github.com/deadsnakes
# APPSTORE_VERSION: 3.10 | 3.11 | 3.12 | 3.13
set -eu
export DEBIAN_FRONTEND=noninteractive
VERSION="${APPSTORE_VERSION:-}"
case "$VERSION" in
  3.10|3.11|3.12|3.13) ;;
  *)
    echo "请选择 Python 版本（3.10 / 3.11 / 3.12 / 3.13），当前未指定有效版本" >&2
    exit 1
    ;;
esac
. /etc/os-release
apt-get update -y
apt-get install -y software-properties-common ca-certificates
if [ "$ID" = "ubuntu" ]; then
  add-apt-repository -y ppa:deadsnakes/ppa
  apt-get update -y
  apt-get install -y "python${VERSION}" "python${VERSION}-venv" "python${VERSION}-dev"
  "python${VERSION}" --version
else
  echo "纯 Debian 官方通道不提供多版本包，请改用 APT 源安装系统 python3，或换 Ubuntu" >&2
  exit 1
fi
echo "Python ${VERSION} 官方通道安装完成"
