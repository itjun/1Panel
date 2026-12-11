#!/bin/sh
# Source: https://www.rust-lang.org/tools/install
# APPSTORE_VERSION: stable | beta | nightly
set -eu
VERSION="${APPSTORE_VERSION:-}"
case "$VERSION" in
  stable|beta|nightly) ;;
  *)
    echo "请选择 Rust 工具链（stable / beta / nightly），当前未指定有效版本" >&2
    exit 1
    ;;
esac
export PATH="$HOME/.cargo/bin:$PATH"
if command -v rustup >/dev/null 2>&1; then
  rustup toolchain install "$VERSION"
  rustup default "$VERSION"
  rustc --version
  cargo --version
  echo "rustup 已切换默认工具链为 ${VERSION}"
  exit 0
fi
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --default-toolchain "$VERSION"
# shellcheck disable=SC1091
. "$HOME/.cargo/env"
rustc --version
cargo --version
echo "rustup 官方安装完成（${VERSION}）"
