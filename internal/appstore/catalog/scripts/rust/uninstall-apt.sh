#!/bin/sh
set -eu
export DEBIAN_FRONTEND=noninteractive
apt-get remove -y rustc cargo || true
apt-get purge -y rustc cargo || true
echo "rustc / cargo APT 已卸载"
