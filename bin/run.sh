#!/bin/sh
# 依赖 zteplus-box (>= 2.5.0) 或 zteplus-runtime (>= 1.0.0) 提供的 lua 5.1 沙箱
set -eu
for rt in "${RPKG_DEP_BIN:-}" "${RPKG_SHARED_BOX:-}"; do
  if [ -n "$rt" ] && [ -x "$rt" ] && "$rt" --has lua >/dev/null 2>&1; then
    exec "$rt" lua "$RPKG_PKG_DIR/app/main.lua"
  fi
done
echo "需要安装 zteplus-box (>= 2.5.0) 或 zteplus-runtime (>= 1.0.0)" >&2
exit 1
