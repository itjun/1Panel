#!/bin/sh
# 安装完成后刷新桌面缓存，并在原来的桌面会话里打开新版本。
# 没有图形会话时只完成安装，不让 apt 失败。

relaunch_env=/run/1panel-relaunch.env
relaunch_sh=/run/1panel-relaunch.sh

# panel_should_stop 与安装前脚本一致：已安装的面板要算「正在运行」，安装助手不算。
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

gui_running() {
  for dir in /proc/[0-9]*; do
    [ -d "$dir" ] || continue
    state=$(awk '/^State:/ {print $2; exit}' "$dir/status" 2>/dev/null || true)
    [ -n "$state" ] && [ "$state" != "Z" ] || continue
    exe=$(readlink "$dir/exe" 2>/dev/null || true)
    cmdline=$(tr '\0' ' ' < "$dir/cmdline" 2>/dev/null || true)
    if panel_should_stop "$exe" "$cmdline"; then
      return 0
    fi
  done
  return 1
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

valid_user() {
  case "$1" in
    ""|*[!A-Za-z0-9._-]*) return 1 ;;
  esac
  return 0
}

# write_session_env 写成安装后用来打开面板的环境文件。
write_session_env() {
  dest=$1
  user=$2
  home=$3
  display=$4
  wayland=$5
  runtime=$6
  dbus=$7
  xauthority=$8
  session_type=$9
  valid_user "$user" || return 1
  [ -n "$home" ] || return 1
  [ -n "$display" ] || [ -n "$wayland" ] || return 1
  : > "$dest"
  chmod 600 "$dest" || true
  emit_env "$dest" PANEL_USER "$user"
  emit_env "$dest" HOME "$home"
  emit_env "$dest" USER "$user"
  emit_env "$dest" LOGNAME "$user"
  emit_env "$dest" DISPLAY "$display"
  emit_env "$dest" WAYLAND_DISPLAY "$wayland"
  emit_env "$dest" XDG_RUNTIME_DIR "$runtime"
  emit_env "$dest" DBUS_SESSION_BUS_ADDRESS "$dbus"
  emit_env "$dest" XAUTHORITY "$xauthority"
  emit_env "$dest" XDG_SESSION_TYPE "$session_type"
}

# session_env_from_login 没有旧进程时，用本机图形登录补一份环境。
session_env_from_login() {
  dest=$1
  command -v loginctl >/dev/null 2>&1 || return 1
  ids=$(loginctl list-sessions --no-legend 2>/dev/null | awk '{print $1}')
  id=
  for id in $ids; do
    active= remote= type= name= display= uid=
    info=$(loginctl show-session "$id" -p Active -p Remote -p Type -p Name -p Display -p User 2>/dev/null || true)
    line=
    # 不用管道，避免变量留在子壳里。
    while IFS= read -r line; do
      case "$line" in
        Active=*) active=${line#Active=} ;;
        Remote=*) remote=${line#Remote=} ;;
        Type=*) type=${line#Type=} ;;
        Name=*) name=${line#Name=} ;;
        Display=*) display=${line#Display=} ;;
        User=*) uid=${line#User=} ;;
      esac
    done << EOF
$info
EOF
    [ "$active" = "yes" ] || continue
    [ "$remote" = "no" ] || continue
    [ "$type" = "wayland" ] || [ "$type" = "x11" ] || continue
    valid_user "$name" || continue
    home=$(getent passwd "$name" | awk -F: '{print $6; exit}')
    runtime=/run/user/$uid
    [ -d "$runtime" ] || continue
    wayland=
    if [ "$type" = "wayland" ] && [ -S "$runtime/wayland-0" ]; then
      wayland=wayland-0
    fi
    dbus=
    if [ -S "$runtime/bus" ]; then
      dbus=unix:path=$runtime/bus
    fi
    xauthority=
    if [ -n "$home" ] && [ -f "$home/.Xauthority" ]; then
      xauthority=$home/.Xauthority
    fi
    write_session_env "$dest" "$name" "$home" "$display" "$wayland" "$runtime" "$dbus" "$xauthority" "$type" && return 0
  done
  return 1
}

open_latest_panel() {
  [ -f "$relaunch_env" ] || return 0
  user=$(. "$relaunch_env"; printf '%s' "${PANEL_USER-}")
  valid_user "$user" || return 0
  cat > "$relaunch_sh" << 'EOF'
#!/bin/sh
set -a
. /run/1panel-relaunch.env
set +a
rm -f /run/1panel-relaunch.env /run/1panel-relaunch.sh
unset PANEL_USER
cd "$HOME" || exit 0
exec /usr/local/bin/1Panel
EOF
  chown "$user" "$relaunch_env" "$relaunch_sh" 2>/dev/null || {
    rm -f "$relaunch_env" "$relaunch_sh"
    return 0
  }
  chmod 700 "$relaunch_env" "$relaunch_sh" 2>/dev/null || {
    rm -f "$relaunch_env" "$relaunch_sh"
    return 0
  }
  su "$user" -s /bin/sh -c 'setsid /bin/sh /run/1panel-relaunch.sh </dev/null >/dev/null 2>&1 &' || true
}

if [ -z "${PANEL_POSTINSTALL_LIB-}" ]; then
  if command -v update-desktop-database >/dev/null 2>&1; then
    update-desktop-database -q /usr/share/applications || true
  fi
  if command -v gtk-update-icon-cache >/dev/null 2>&1; then
    gtk-update-icon-cache -q -t -f /usr/share/icons/hicolor || true
  fi
  if gui_running; then
    rm -f "$relaunch_env"
  elif [ ! -f "$relaunch_env" ]; then
    session_env_from_login "$relaunch_env" || true
    open_latest_panel
  else
    open_latest_panel
  fi
  exit 0
fi
