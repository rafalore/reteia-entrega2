#!/usr/bin/env bash
#
# check-ffmpeg.sh — Diagnostic and install helper for ffmpeg / ffprobe.
#
# Checks whether ffmpeg and ffprobe are installed, prints version and
# relevant codec support, and prints copy-paste install commands for the
# detected platform. Exits 0 when both binaries are available, 1 otherwise.
#
# Usage:
#   scripts/check-ffmpeg.sh
#   scripts/check-ffmpeg.sh --json
#
# Project: Reteia (comway-panel)
# License: MIT

set -euo pipefail

JSON=false
if [[ "${1:-}" == "--json" ]]; then
  JSON=true
fi

FFMPEG_BIN="${RETEIA_FFMPEG_PATH:-ffmpeg}"
FFPROBE_BIN="${RETEIA_FFPROBE_PATH:-ffprobe}"

ffmpeg_version=""
ffprobe_version=""
ffmpeg_ok=false
ffprobe_ok=false
libx264_ok=false
libx265_ok=false
aac_ok=false

if command -v "$FFMPEG_BIN" >/dev/null 2>&1; then
  ffmpeg_version="$($FFMPEG_BIN -version 2>/dev/null | head -n 1 || true)"
  ffmpeg_ok=true
fi

if command -v "$FFPROBE_BIN" >/dev/null 2>&1; then
  ffprobe_version="$($FFPROBE_BIN -version 2>/dev/null | head -n 1 || true)"
  ffprobe_ok=true
fi

if [[ "$ffmpeg_ok" == true ]]; then
  codecs="$($FFMPEG_BIN -codecs 2>/dev/null || true)"
  if echo "$codecs" | grep -q 'libx264'; then
    libx264_ok=true
  fi
  if echo "$codecs" | grep -q 'libx265'; then
    libx265_ok=true
  fi
  if echo "$codecs" | grep -q 'aac'; then
    aac_ok=true
  fi
fi

detect_os() {
  if [[ "$OSTYPE" == "linux-gnu"* ]]; then
    if command -v apt-get >/dev/null 2>&1; then
      echo "debian"
    elif command -v dnf >/dev/null 2>&1; then
      echo "rhel-dnf"
    elif command -v yum >/dev/null 2>&1; then
      echo "rhel-yum"
    else
      echo "linux"
    fi
  elif [[ "$OSTYPE" == "darwin"* ]]; then
    echo "macos"
  else
    echo "unknown"
  fi
}

OS=$(detect_os)

install_commands() {
  case "$OS" in
    debian)
      echo "sudo apt-get update && sudo apt-get install -y ffmpeg"
      ;;
    rhel-dnf)
      echo "sudo dnf install -y ffmpeg"
      ;;
    rhel-yum)
      echo "sudo yum install -y ffmpeg"
      ;;
    macos)
      echo "brew install ffmpeg"
      ;;
    *)
      echo "# Install ffmpeg using your distribution package manager."
      echo "# Example (Alpine): apk add ffmpeg"
      ;;
  esac
}

overall_ok=false
if [[ "$ffmpeg_ok" == true && "$ffprobe_ok" == true ]]; then
  overall_ok=true
fi

if [[ "$JSON" == true ]]; then
  escape_json() {
    printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g; s/\t/\\t/g; s/\n/\\n/g; s/\r/\\r/g'
  }
  printf '{"ok":%s,"ffmpeg":%s,"ffprobe":%s,"libx264":%s,"libx265":%s,"aac":%s,"os":"%s","ffmpegVersion":"%s","ffprobeVersion":"%s"}\n' \
    "$overall_ok" "$ffmpeg_ok" "$ffprobe_ok" "$libx264_ok" "$libx265_ok" "$aac_ok" "$(escape_json "$OS")" \
    "$(escape_json "$ffmpeg_version")" "$(escape_json "$ffprobe_version")"
else
  echo "==================================="
  echo " Reteia ffmpeg / ffprobe checker"
  echo "==================================="
  echo ""
  echo "ffmpeg:   $([ "$ffmpeg_ok" == true ] && echo "✅ installed" || echo "❌ not found")"
  echo "ffprobe:  $([ "$ffprobe_ok" == true ] && echo "✅ installed" || echo "❌ not found")"
  if [[ "$ffmpeg_ok" == true ]]; then
    echo "version:  $ffmpeg_version"
  fi
  echo ""
  echo "Codec support:"
  echo "  libx264 (H.264): $([ "$libx264_ok" == true ] && echo "yes" || echo "no")"
  echo "  libx265 (HEVC):  $([ "$libx265_ok" == true ] && echo "yes" || echo "no")"
  echo "  AAC audio:       $([ "$aac_ok" == true ] && echo "yes" || echo "no")"
  echo ""
  if [[ "$overall_ok" == true ]]; then
    echo "Status: ✅ ffmpeg ready"
  else
    echo "Status: ❌ ffmpeg not ready"
    echo ""
    echo "Install command ($OS):"
    install_commands
    echo ""
    echo "After installing, run this script again to verify."
  fi
fi

if [[ "$overall_ok" == true ]]; then
  exit 0
else
  exit 1
fi
