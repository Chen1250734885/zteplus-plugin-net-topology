#!/usr/bin/env bash
# 离线校验：Lua 5.1 跑后台逻辑（lupa）+ 打包校验（rpkg lint / verify_rpkg.py）
# 用法：ZTEPLUS_ROOT=/path/to/zteplus bash verify.sh
set -euo pipefail

PLUGIN_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="${ZTEPLUS_ROOT:-$(cd "$PLUGIN_DIR/../.." && pwd)}"
VERIFY_PY="$REPO_ROOT/tools/verify_rpkg.py"

echo "== 1) Lua 后台逻辑（需要 python3 + lupa） =="
if python3 -c 'import lupa' >/dev/null 2>&1; then
  (cd "$PLUGIN_DIR" && python3 dev/gen_fixture.py && python3 dev/run_lua.py)
else
  echo "跳过：未安装 lupa（pip install lupa）"
fi

echo "== 2) 静态检查 =="
sh -n "$PLUGIN_DIR/bin/run.sh"
for js in "$PLUGIN_DIR"/web/*.js; do node --check "$js"; done
python3 -m json.tool "$PLUGIN_DIR/manifest.json" >/dev/null

echo "== 3) 打包并校验（如已有 rpkg） =="
PACK="$PLUGIN_DIR/dist/net-topology-any.rpkg"
if command -v rpkg >/dev/null 2>&1; then
  bash "$PLUGIN_DIR/pack.sh" "$PACK"
  if [[ -f "$VERIFY_PY" ]]; then
    python3 -I "$VERIFY_PY" --in "$PACK" > /dev/null && echo "verify_rpkg.py: OK"
  fi
else
  echo "跳过：未找到 rpkg 可执行文件（先在 zteplus 源码仓构建 ./cmd/rpkg）"
fi
