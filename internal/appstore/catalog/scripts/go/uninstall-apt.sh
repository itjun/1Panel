#!/bin/sh
set -eu
export DEBIAN_FRONTEND=noninteractive
apt-get remove -y golang-go || true
apt-get purge -y golang-go || true
echo "golang-go APT 已卸载"
