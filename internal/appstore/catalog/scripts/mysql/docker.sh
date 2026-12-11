#!/bin/sh
# Source: https://hub.docker.com/_/mysql
# APPSTORE_VERSION: 8.0 | 8.4
set -eu
VERSION="${APPSTORE_VERSION:-}"
case "$VERSION" in
  8.0|8.4) ;;
  *)
    echo "请选择 MySQL 版本（8.0 / 8.4），当前未指定有效版本" >&2
    exit 1
    ;;
esac
IMAGE="mysql:${VERSION}"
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
NAME=1panel-mysql
ROOT_PASSWORD="${MYSQL_ROOT_PASSWORD:-1panel-mysql-root}"
if docker ps -a --format '{{.Names}}' | grep -qx "$NAME"; then
  cur=$(docker inspect --format='{{.Config.Image}}' "$NAME" 2>/dev/null || true)
  if echo "$cur" | grep -Eq "(^|/)mysql:${VERSION}($|[^0-9])"; then
    docker start "$NAME" >/dev/null
    echo "容器 $NAME 已是 ${IMAGE}，已尝试启动"
    docker ps --filter "name=^/${NAME}$"
    echo "MySQL Docker 安装完成"
    exit 0
  fi
  echo "容器 $NAME 已存在（镜像: ${cur:-未知}），与目标 ${IMAGE} 不符，请先卸载再安装" >&2
  exit 1
fi
docker_pull "$IMAGE"
docker run -d --name "$NAME" --restart unless-stopped \
  -e MYSQL_ROOT_PASSWORD="$ROOT_PASSWORD" \
  -p 3306:3306 "$IMAGE"
echo "初始 root 密码: $ROOT_PASSWORD （可用环境变量 MYSQL_ROOT_PASSWORD 覆盖）"
docker ps --filter "name=^/${NAME}$"
echo "MySQL Docker ${IMAGE} 安装完成"
