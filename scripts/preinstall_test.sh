#!/bin/sh
# 核对安装前该结束哪些进程：已安装的面板要结束，开发构建和正在安装的助手留下。
set -eu

root=$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)
# shellcheck disable=SC1091
PANEL_PREINSTALL_LIB=1
. "$root/build/linux/nfpm/scripts/preinstall.sh"

fail() {
  echo "preinstall_test: $*" >&2
  exit 1
}

expect_stop() {
  if ! panel_should_stop "$1" "$2"; then
    fail "应结束：$1 [$2]"
  fi
}

expect_keep() {
  if panel_should_stop "$1" "$2"; then
    fail "应留下：$1 [$2]"
  fi
}

expect_stop "/usr/local/bin/Andrew" "/usr/local/bin/Andrew"
expect_stop "/usr/local/bin/Andrew (deleted)" "/usr/local/bin/Andrew"
expect_keep "/home/debian/iLearn/Andrew/bin/Andrew" "/home/debian/iLearn/Andrew/bin/Andrew"
expect_keep "/usr/local/bin/Andrew" "/usr/local/bin/Andrew update-apply --deb /tmp/package.deb --sha256 abc"
expect_keep "/usr/local/bin/Andrew (deleted)" "/usr/local/bin/Andrew update-apply --deb /tmp/package.deb"
expect_keep "" ""
expect_keep "/usr/bin/bash" "bash"
state_is_alive "R" || fail "运行中的进程应保留"
state_is_alive "S" || fail "睡眠中的进程应保留"
if state_is_alive "Z"; then
  fail "僵尸进程不应再占着旧版本"
fi
if state_is_alive ""; then
  fail "读不到状态时不应当成还在运行"
fi

# 安装后脚本用同一套判断，并要把带引号的家目录原样写回环境文件。
(
  PANEL_POSTINSTALL_LIB=1
  # shellcheck disable=SC1091
  . "$root/build/linux/nfpm/scripts/postinstall.sh"
  expect_stop "/usr/local/bin/Andrew" "/usr/local/bin/Andrew"
  expect_keep "/usr/local/bin/Andrew" "/usr/local/bin/Andrew update-apply --deb /tmp/a.deb"
  expect_keep "/home/debian/iLearn/Andrew/bin/Andrew" "/home/debian/iLearn/Andrew/bin/Andrew"
  dir=$(mktemp -d)
  write_session_env "$dir/env" "debian" "/home/a'b" ":1" "wayland-0" "/run/user/1000" "unix:path=/run/user/1000/bus" "/home/a'b/.Xauthority" "wayland" || fail "应写出会话环境"
  # shellcheck disable=SC1091
  . "$dir/env"
  [ "$PANEL_USER" = "debian" ] || fail "用户未写回：$PANEL_USER"
  [ "$HOME" = "/home/a'b" ] || fail "家目录未写回：$HOME"
  [ "$DISPLAY" = ":1" ] || fail "DISPLAY 未写回：$DISPLAY"
  [ "$WAYLAND_DISPLAY" = "wayland-0" ] || fail "WAYLAND_DISPLAY 未写回：$WAYLAND_DISPLAY"
  [ "$XAUTHORITY" = "/home/a'b/.Xauthority" ] || fail "XAUTHORITY 未写回：$XAUTHORITY"
  if write_session_env "$dir/env" "bad user" "/home/debian" ":1" "" "" "" "" "x11"; then
    fail "用户名含空格时应拒绝"
  fi
  if write_session_env "$dir/env" "debian" "/home/debian" "" "" "" "" "" "wayland"; then
    fail "没有屏幕时应拒绝"
  fi
  rm -rf "$dir"
)

echo "preinstall_test: ok"
