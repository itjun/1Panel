#!/bin/sh
set -eu
echo "发行版 python3 是系统基础组件，商店不卸载 python3 本体" >&2
echo "仅移除本商店额外安装的 pip / venv"
export DEBIAN_FRONTEND=noninteractive
apt-get remove -y python3-pip python3-venv || true
echo "已移除 python3-pip / python3-venv（python3 仍保留）"
