#!/usr/bin/env bash
# Debian 13+ / Ubuntu 24.04+ 的 amd64：写入 Andrew APT 源并安装 andrew。
# 不支持时说明原因并退出，不改系统源。可重复执行。
#
#   curl -fsSL https://itjun.github.io/andrew/install-apt.sh | sudo bash
set -euo pipefail

# apt_supported 判断发行版是否在支持范围内。参数是 os-release 的 ID 与 VERSION_ID。
apt_supported() {
  local id="$1"
  local version_id="$2"
  local major min
  case "$id" in
    debian) min=13 ;;
    ubuntu) min=24 ;;
    *) return 1 ;;
  esac
  major="${version_id%%.*}"
  [[ "$major" =~ ^[0-9]+$ ]] || return 1
  [[ "$major" -ge "$min" ]]
}

install_apt() {
  if [[ "$(uname -m)" != "x86_64" ]]; then
    echo "Andrew 的 APT 源只提供 amd64，当前架构是 $(uname -m)。" >&2
    exit 1
  fi
  if [[ ! -r /etc/os-release ]]; then
    echo "读不到 /etc/os-release，无法确认是不是 Debian 13 或 Ubuntu 24.04。" >&2
    exit 1
  fi
  # shellcheck disable=SC1091
  . /etc/os-release
  if ! apt_supported "${ID:-}" "${VERSION_ID:-}"; then
    echo "Andrew 的 APT 源只支持 Debian 13 及以上、Ubuntu 24.04 及以上。当前是 ${PRETTY_NAME:-未知系统}。" >&2
    exit 1
  fi
  if [[ "$(id -u)" -ne 0 ]]; then
    echo "请用 sudo 运行这条安装命令。" >&2
    exit 1
  fi
  if ! command -v curl >/dev/null; then
    echo "需要 curl 才能下载签名公钥。" >&2
    exit 1
  fi

  install -d -m 0755 /etc/apt/keyrings
  curl -fsSL -o /etc/apt/keyrings/andrew-archive-keyring.gpg \
    https://itjun.github.io/andrew/apt/andrew-archive-keyring.gpg
  chmod a+r /etc/apt/keyrings/andrew-archive-keyring.gpg
  cat > /etc/apt/sources.list.d/andrew.sources <<'EOF'
Types: deb
URIs: https://itjun.github.io/andrew/apt
Suites: stable
Components: main
Architectures: amd64
Signed-By: /etc/apt/keyrings/andrew-archive-keyring.gpg
EOF
  apt-get update
  apt-get install -y andrew
}

# curl | bash 时没有脚本路径，BASH_SOURCE[0] 不存在；set -u 会因此直接退出。
# 被 source 时 BASH_SOURCE[0] 是本文件，$0 是调用方，两者不同，不安装。
if [[ -z "${BASH_SOURCE[0]-}" || "${BASH_SOURCE[0]}" == "$0" ]]; then
  install_apt
fi
