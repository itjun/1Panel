#!/bin/sh
# Source: https://www.rabbitmq.com/docs/install-debian
set -eu
export DEBIAN_FRONTEND=noninteractive
. /etc/os-release
CODENAME="$VERSION_CODENAME"
DIST=ubuntu
if [ "$ID" = "debian" ]; then DIST=debian; fi
case "$CODENAME" in
  jammy|noble|bookworm|bullseye|focal|trixie) ;;
  *) CODENAME=noble; echo "RabbitMQ 源可能尚未支持 $VERSION_CODENAME，改用 $CODENAME" ;;
esac

rm -f /etc/apt/sources.list.d/rabbitmq.list /etc/apt/sources.list.d/rabbitmq.sources
apt-get update -y
apt-get install -y curl ca-certificates gnupg apt-transport-https

curl -1sLf "https://keys.openpgp.org/vks/v1/by-fingerprint/0A9AF2115F4687BD29803A206B73A36E6026DFCA" \
  | gpg --dearmor | tee /usr/share/keyrings/com.rabbitmq.team.gpg > /dev/null

ARCH=$(dpkg --print-architecture)
# 官方文档格式：URI 含代号，Suite 再写一遍代号，Component=main
tee /etc/apt/sources.list.d/rabbitmq.list >/dev/null <<EOF
deb [arch=${ARCH} signed-by=/usr/share/keyrings/com.rabbitmq.team.gpg] https://deb1.rabbitmq.com/rabbitmq-erlang/${DIST}/${CODENAME} ${CODENAME} main
deb [arch=${ARCH} signed-by=/usr/share/keyrings/com.rabbitmq.team.gpg] https://deb2.rabbitmq.com/rabbitmq-erlang/${DIST}/${CODENAME} ${CODENAME} main
deb [arch=${ARCH} signed-by=/usr/share/keyrings/com.rabbitmq.team.gpg] https://deb1.rabbitmq.com/rabbitmq-server/${DIST}/${CODENAME} ${CODENAME} main
deb [arch=${ARCH} signed-by=/usr/share/keyrings/com.rabbitmq.team.gpg] https://deb2.rabbitmq.com/rabbitmq-server/${DIST}/${CODENAME} ${CODENAME} main
EOF

apt-get update -y
apt-get install -y erlang-base erlang-asn1 erlang-crypto erlang-eldap erlang-ftp erlang-inets \
  erlang-mnesia erlang-os-mon erlang-parsetools erlang-public-key erlang-runtime-tools \
  erlang-snmp erlang-ssl erlang-syntax-tools erlang-tftp erlang-tools erlang-xmerl
apt-get install -y -o Dpkg::Options::="--force-confnew" rabbitmq-server
systemctl enable rabbitmq-server || true
systemctl restart rabbitmq-server || true
rabbitmqctl version || true
echo "RabbitMQ 官方源安装完成"
