#!/bin/sh
set -eu
rm -rf "$HOME/.bun"
rm -f /etc/profile.d/bun.sh
# npm 全局安装的 bun
if command -v npm >/dev/null 2>&1; then
  npm uninstall -g bun 2>/dev/null || true
fi
echo "Bun 已卸载"
