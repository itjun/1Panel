#!/bin/sh
# Source: https://www.elastic.co/guide/en/elasticsearch/reference/current/docker.html
# APPSTORE_VERSION: 如 8.15.0
set -eu
VERSION="${APPSTORE_VERSION:-}"
case "$VERSION" in
  7.17.24|8.15.0|8.17.0) ;;
  *)
    echo "请选择 Elasticsearch 版本，当前未指定有效版本: ${VERSION:-空}" >&2
    exit 1
    ;;
esac
IMAGE="docker.elastic.co/elasticsearch/elasticsearch:${VERSION}"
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
NAME=1panel-elasticsearch
if docker ps -a --format '{{.Names}}' | grep -qx "$NAME"; then
  cur=$(docker inspect --format='{{.Config.Image}}' "$NAME" 2>/dev/null || true)
  if echo "$cur" | grep -Fq "elasticsearch:${VERSION}"; then
    docker start "$NAME" >/dev/null
    echo "容器 $NAME 已是 ${IMAGE}，已尝试启动"
    docker ps --filter "name=^/${NAME}$"
    echo "Elasticsearch Docker 安装完成（已关闭 xpack.security，仅供试验）"
    exit 0
  fi
  echo "容器 $NAME 已存在（镜像: ${cur:-未知}），与目标 ${IMAGE} 不符，请先卸载再安装" >&2
  exit 1
fi
docker_pull "$IMAGE"
docker run -d --name "$NAME" --restart unless-stopped \
  -e discovery.type=single-node \
  -e xpack.security.enabled=false \
  -e ES_JAVA_OPTS="-Xms512m -Xmx512m" \
  -p 9200:9200 -p 9300:9300 \
  "$IMAGE"
docker ps --filter "name=^/${NAME}$"
echo "Elasticsearch Docker ${IMAGE} 安装完成（已关闭 xpack.security，仅供试验）"
