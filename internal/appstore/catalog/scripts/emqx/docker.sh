#!/bin/sh
# Source: https://hub.docker.com/r/emqx/emqx
# APPSTORE_VERSION: 如 5.8.3
set -eu
VERSION="${APPSTORE_VERSION:-}"
case "$VERSION" in
  5.7.2|5.8.3) ;;
  *)
    echo "请选择 EMQX 版本，当前未指定有效版本: ${VERSION:-空}" >&2
    exit 1
    ;;
esac
IMAGE="emqx/emqx:${VERSION}"
if ! command -v docker >/dev/null 2>&1; then
  echo "未检测到 Docker，请先安装 Docker 引擎" >&2
  exit 1
fi
docker_pull() {
  img="$1"
  if docker pull "$img"; then return 0; fi
  echo "直连拉取失败，尝试镜像加速: $img" >&2
  for mirror in docker.m.daocloud.io; do
    if docker pull "${mirror}/${img}"; then
      docker tag "${mirror}/${img}" "$img"
      return 0
    fi
  done
  return 1
}
NAME=1panel-emqx
if docker ps -a --format '{{.Names}}' | grep -qx "$NAME"; then
  cur=$(docker inspect --format='{{.Config.Image}}' "$NAME" 2>/dev/null || true)
  if echo "$cur" | grep -Eq "(^|/)emqx(/emqx)?:${VERSION}$"; then
    docker start "$NAME" >/dev/null
    echo "容器 $NAME 已是 ${IMAGE}，已尝试启动"
    docker ps --filter "name=^/${NAME}$"
    echo "EMQX Docker 安装完成（Dashboard 18083）"
    exit 0
  fi
  echo "容器 $NAME 已存在（镜像: ${cur:-未知}），与目标 ${IMAGE} 不符，请先卸载再安装" >&2
  exit 1
fi
docker_pull "$IMAGE"
docker run -d --name "$NAME" --restart unless-stopped \
  -p 1883:1883 -p 8083:8083 -p 8084:8084 -p 8883:8883 -p 18083:18083 \
  "$IMAGE"
docker ps --filter "name=^/${NAME}$"
echo "EMQX Docker ${IMAGE} 安装完成（Dashboard 18083）"
