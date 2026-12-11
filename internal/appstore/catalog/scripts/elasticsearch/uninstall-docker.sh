#!/bin/sh
set -eu
NAME=1panel-elasticsearch
if docker ps -a --format '{{.Names}}' 2>/dev/null | grep -qx "$NAME"; then
  docker rm -f "$NAME"
  echo "容器 $NAME 已删除"
else
  echo "未找到容器 $NAME"
fi
