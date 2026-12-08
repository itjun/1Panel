#!/bin/sh
# 解开新包之前结束已安装的旧进程，并把原桌面会话记下来，供安装完成后打开新版本。
# 应用内更新的 update-apply 正在执行本次安装，不能结束。

relaunch_env=/run/1panel-relaunch.env

# panel_should_stop 判断该进程是不是要结束的已安装面板。
# 参数是 /proc/<pid>/exe 的读值和 cmdline。
panel_should_stop() {
  exe=$1
  cmdline=$2
  if [ "$exe" != "/usr/local/bin/1Panel" ] && [ "$exe" != "/usr/local/bin/1Panel (deleted)" ]; then
    return 1
  fi
  case "$cmdline" in
    *update-apply*) return 1 ;;
  esac
  return 0
}

# sh_quote 把字符串收成单引号，便于写入可 source 的环境文件。
sh_quote() {
  printf "'"
  printf '%s' "$1" | sed "s/'/'\\\\''/g"
  printf "'"
}

emit_env() {
  dest=$1
  key=$2
  val=$3
  [ -n "$val" ] || return 0
  case "$val" in
    *"
"*) return 0 ;;
  esac
  printf '%s=%s\n' "$key" "$(sh_quote "$val")" >> "$dest"
}

proc_env() {
  pid=$1
  key=$2
  tr '\0' '\n' < "/proc/$pid/environ" 2>/dev/null | sed -n "s/^${key}=//p" | head -n 1
}

# save_relaunch_env 记下即将结束的面板属于哪个用户、哪块屏幕。
save_relaunch_env() {
  pid=$1
  dest=$2
  uid=$(awk '/^Uid:/ {print $2; exit}' "/proc/$pid/status" 2>/dev/null || true)
  user=$(id -nu "$uid" 2>/dev/null || true)
  case "$user" in
    ""|*[!A-Za-z0-9._-]*) return 1 ;;
  esac
  home=$(proc_env "$pid" HOME)
  if [ -z "$home" ]; then
    home=$(getent passwd "$user" | awk -F: '{print $6; exit}')
  fi
  [ -n "$home" ] || return 1
  : > "$dest"
  chmod 600 "$dest" || true
  emit_env "$dest" PANEL_USER "$user"
  emit_env "$dest" HOME "$home"
  emit_env "$dest" USER "$user"
  emit_env "$dest" LOGNAME "$user"
  key=
  for key in LANG LANGUAGE PATH DISPLAY WAYLAND_DISPLAY XDG_RUNTIME_DIR \
    DBUS_SESSION_BUS_ADDRESS XAUTHORITY XDG_CURRENT_DESKTOP \
    XDG_SESSION_TYPE XDG_SESSION_CLASS DESKTOP_SESSION; do
    emit_env "$dest" "$key" "$(proc_env "$pid" "$key")"
  done
}

save_first_relaunch() {
  dest=$1
  for dir in /proc/[0-9]*; do
    [ -d "$dir" ] || continue
    if panel_matches_dir "$dir"; then
      save_relaunch_env "${dir#/proc/}" "$dest" && return 0
    fi
  done
  return 1
}

stop_running_panel() {
  signal_matching TERM
  i=0
  while [ "$i" -lt 5 ]; do
    if ! any_matching; then
      return 0
    fi
    sleep 1
    i=$((i + 1))
  done
  signal_matching KILL
}

signal_matching() {
  sig=$1
  for dir in /proc/[0-9]*; do
    [ -d "$dir" ] || continue
    pid=${dir#/proc/}
    if panel_matches_dir "$dir"; then
      kill -s "$sig" "$pid" 2>/dev/null || true
    fi
  done
}

any_matching() {
  for dir in /proc/[0-9]*; do
    [ -d "$dir" ] || continue
    if panel_matches_dir "$dir"; then
      return 0
    fi
  done
  return 1
}

# state_is_alive 把已退出、尚未被回收的僵尸排除掉，避免安装完成后误以为旧窗口还在。
state_is_alive() {
  [ -n "$1" ] && [ "$1" != "Z" ]
}

panel_matches_dir() {
  dir=$1
  state=$(awk '/^State:/ {print $2; exit}' "$dir/status" 2>/dev/null || true)
  state_is_alive "$state" || return 1
  exe=$(readlink "$dir/exe" 2>/dev/null || true)
  cmdline=$(tr '\0' ' ' < "$dir/cmdline" 2>/dev/null || true)
  panel_should_stop "$exe" "$cmdline"
}

# 测试 source 时设置 PANEL_PREINSTALL_LIB，避免真的发信号。
if [ -z "${PANEL_PREINSTALL_LIB-}" ]; then
  save_first_relaunch "$relaunch_env" || true
  stop_running_panel
  exit 0
fi
