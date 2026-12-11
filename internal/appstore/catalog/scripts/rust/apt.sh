#!/bin/sh
# Source: Debian/Ubuntu rustc
set -eu
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y rustc cargo
rustc --version
cargo --version
echo "rustc/cargo APT 安装完成"
