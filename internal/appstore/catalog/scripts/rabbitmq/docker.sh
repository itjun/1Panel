#!/bin/sh
# Source: https://hub.docker.com/_/rabbitmq
# APPSTORE_VERSION: 3 | 4
set -eu
VERSION="${APPSTORE_VERSION:-}"
case "$VERSION" in
  3|4) ;;
  *)
    echo "请选择 RabbitMQ 版本（3 / 4），当前未指定有效版本" >&2
    exit 1
    ;;
esac
IMAGE="rabbitmq:${VERSION}-management"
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
NAME=1panel-rabbitmq
if docker ps -a --format '{{.Names}}' | grep -qx "$NAME"; then
  cur=$(docker inspect --format='{{.Config.Image}}' "$NAME" 2>/dev/null || true)
  if echo "$cur" | grep -Eq "(^|/)rabbitmq:${VERSION}-management"; then
    docker start "$NAME" >/dev/null
    echo "容器 $NAME 已是 ${IMAGE}，已尝试启动"
    docker ps --filter "name=^/${NAME}$"
    echo "RabbitMQ Docker 安装完成（管理台 15672）"
    exit 0
  fi
  echo "容器 $NAME 已存在（镜像: ${cur:-未知}），与目标 ${IMAGE} 不符，请先卸载再安装" >&2
  exit 1
fi
docker_pull "$IMAGE"
docker run -d --name "$NAME" --restart unless-stopped \
  -p 5672:5672 -p 15672:15672 "$IMAGE"
docker ps --filter "name=^/${NAME}$"
echo "RabbitMQ Docker ${IMAGE} 安装完成（管理台 15672）"
