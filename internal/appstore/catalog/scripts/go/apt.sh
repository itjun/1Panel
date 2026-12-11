#!/bin/sh
# Source: Debian/Ubuntu golang-go
set -eu
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y golang-go
go version
echo "golang-go APT 安装完成"
