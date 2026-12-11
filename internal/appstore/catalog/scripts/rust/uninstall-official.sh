#!/bin/sh
set -eu
export PATH="$HOME/.cargo/bin:$PATH"
if command -v rustup >/dev/null 2>&1; then
  rustup self uninstall -y
  echo "rustup 已卸载"
elif [ -x "$HOME/.cargo/bin/rustup" ]; then
  "$HOME/.cargo/bin/rustup" self uninstall -y
  echo "rustup 已卸载"
else
  rm -rf "$HOME/.cargo" "$HOME/.rustup"
  echo "已清理 ~/.cargo 与 ~/.rustup"
fi
