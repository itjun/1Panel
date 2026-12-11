#!/bin/sh
# Source: https://docs.docker.com/engine/install/ubuntu/
# APPSTORE_VERSION: 26 | 27 | 28 | 29（安装该大版本在官方源中的最新补丁）
set -eu
export DEBIAN_FRONTEND=noninteractive
VERSION="${APPSTORE_VERSION:-}"
case "$VERSION" in
  26|27|28|29) ;;
  *)
    echo "请选择 Docker CE 大版本（26 / 27 / 28 / 29），当前未指定有效版本" >&2
    exit 1
    ;;
esac

. /etc/os-release
case "$ID" in
  ubuntu|debian) ;;
  *) echo "仅支持 Debian/Ubuntu，当前: $ID" >&2; exit 1 ;;
esac

apt-get update -y
apt-get install -y ca-certificates curl
install -m 0755 -d /etc/apt/keyrings
i=0
while [ "$i" -lt 5 ]; do
  if curl -fsSL --retry 3 --retry-delay 2 "https://download.docker.com/linux/${ID}/gpg" -o /etc/apt/keyrings/docker.asc; then
    break
  fi
  i=$((i + 1))
  sleep 2
done
if [ ! -s /etc/apt/keyrings/docker.asc ]; then
  echo "下载 Docker 官方 GPG 失败" >&2
  exit 1
fi
chmod a+r /etc/apt/keyrings/docker.asc

echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/${ID} ${VERSION_CODENAME} stable" \
  > /etc/apt/sources.list.d/docker.list

apt-get update -y

# 先确认官方源里确有该大版本，再动本机已有 docker.io，避免卸掉后装不上
CE_VER=$(apt-cache madison docker-ce 2>/dev/null | awk -v maj="$VERSION" '
  $1 == "docker-ce" {
    ver=$3
    if (ver ~ "(^|:)" maj "\\.") { print ver; exit }
  }')
if [ -z "$CE_VER" ]; then
  echo "官方源中未找到 Docker CE ${VERSION}.x（当前发行版可能尚未提供），未改动本机已有 Docker" >&2
  exit 1
fi
CLI_VER=$(apt-cache madison docker-ce-cli 2>/dev/null | awk -v maj="$VERSION" '
  $1 == "docker-ce-cli" {
    ver=$3
    if (ver ~ "(^|:)" maj "\\.") { print ver; exit }
  }')
if [ -z "$CLI_VER" ]; then
  CLI_VER="$CE_VER"
fi

# 与发行版 docker.io / 旧包冲突时再卸掉
apt-get remove -y docker.io docker-doc docker-compose docker-compose-v2 podman-docker containerd runc 2>/dev/null || true

apt-get install -y \
  "docker-ce=${CE_VER}" \
  "docker-ce-cli=${CLI_VER}" \
  containerd.io \
  docker-buildx-plugin \
  docker-compose-plugin
systemctl enable --now docker
docker version
echo "Docker CE ${VERSION}.x 安装完成（包版本 ${CE_VER}）"
