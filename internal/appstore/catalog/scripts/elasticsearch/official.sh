#!/bin/sh
# Source: https://www.elastic.co/guide/en/elasticsearch/reference/current/deb.html
set -eu
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y curl ca-certificates gnupg apt-transport-https

curl -fsSL https://artifacts.elastic.co/GPG-KEY-elasticsearch | gpg --dearmor -o /usr/share/keyrings/elasticsearch-keyring.gpg
echo "deb [signed-by=/usr/share/keyrings/elasticsearch-keyring.gpg] https://artifacts.elastic.co/packages/8.x/apt stable main" \
  > /etc/apt/sources.list.d/elastic-8.x.list
apt-get update -y
# 官方包较大，拉不满时会失败；可改用 Docker 方式
if ! apt-get install -y elasticsearch; then
  echo "Elasticsearch 官方 apt 安装失败（常见原因：下载超时），请改用 Docker 方式" >&2
  exit 1
fi
systemctl enable elasticsearch || true
systemctl start elasticsearch || true
echo "Elasticsearch 官方源安装完成（默认可能仅本机监听）"
