#!/bin/sh
# 依赖唯一官方公共底座 zteplus-box (>= 2.6.0) 提供的 Lua 5.1 沙箱与运行时能力
# （原独立 zteplus-runtime 已并入 zteplus-box 并归档下架，不再单独探测）
set -eu
for rt in "${RPKG_DEP_BIN:-}" "${RPKG_SHARED_BOX:-}"; do
  if [ -n "$rt" ] && [ -x "$rt" ] && "$rt" --has lua >/dev/null 2>&1; then
    exec "$rt" lua "$RPKG_PKG_DIR/app/main.lua"
  fi
done
echo "需要安装官方公共底座 zteplus-box (>= 2.6.0)" >&2
exit 1
