#!/bin/sh
# Source: Debian/Ubuntu python3
set -eu
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y python3 python3-pip python3-venv
python3 --version
pip3 --version || true
echo "Python3 APT 安装完成"
