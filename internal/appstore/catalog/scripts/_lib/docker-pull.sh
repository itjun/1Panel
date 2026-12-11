#!/bin/sh
# 供 Docker 安装脚本 source：优先直连，失败时走公共镜像加速再 tag 回原名
docker_pull() {
  img="$1"
  if docker pull "$img"; then
    return 0
  fi
  echo "直连拉取失败，尝试镜像加速: $img" >&2
  for mirror in docker.m.daocloud.io dockerproxy.net; do
    if docker pull "${mirror}/${img}"; then
      docker tag "${mirror}/${img}" "$img"
      return 0
    fi
  done
  echo "拉取镜像失败: $img" >&2
  return 1
}
