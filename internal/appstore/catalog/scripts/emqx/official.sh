#!/bin/sh
# Source: https://docs.emqx.com/en/emqx/latest/deploy/install-ubuntu.html
set -eu
export DEBIAN_FRONTEND=noninteractive
. /etc/os-release
CODENAME="$VERSION_CODENAME"
case "$CODENAME" in
  jammy|noble|focal) ;;
  *) CODENAME=noble; echo "发行版代号 $VERSION_CODENAME 可能无 EMQX 源，改用 $CODENAME" ;;
esac

apt-get update -y
apt-get install -y curl ca-certificates gnupg
rm -f /etc/apt/sources.list.d/emqx*.list /etc/apt/sources.list.d/emqx_emqx.list

# 官方安装脚本支持 os=/dist= 覆盖探测结果
curl -fsSL https://assets.emqx.com/scripts/install-emqx-deb.sh -o /tmp/install-emqx-deb.sh
os=ubuntu dist="$CODENAME" bash /tmp/install-emqx-deb.sh
rm -f /tmp/install-emqx-deb.sh

apt-get update -y
apt-get install -y emqx
systemctl enable --now emqx
emqx ctl status || true
echo "EMQX 官方源安装完成"
