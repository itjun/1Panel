#!/bin/sh
# Source: Debian/Ubuntu build-essential
set -eu
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y build-essential gdb cmake pkg-config
gcc --version
g++ --version
make --version
echo "C/C++ 工具链 APT 安装完成"
