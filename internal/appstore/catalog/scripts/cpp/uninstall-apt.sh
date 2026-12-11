#!/bin/sh
set -eu
export DEBIAN_FRONTEND=noninteractive
apt-get remove -y build-essential gdb cmake pkg-config || true
apt-get purge -y build-essential gdb cmake pkg-config || true
echo "build-essential 及相关工具已卸载"
