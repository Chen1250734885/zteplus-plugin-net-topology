#!/usr/bin/env bash
# 打包 net-topology：只把 manifest / bin / app / web / assets 装进 .rpkg（README、docs、dev 留在仓库）
# 用法：ZTEPLUS_ROOT=/path/to/zteplus bash pack.sh [输出 .rpkg 路径]
# 可选签名：RPKG_KEY=/path/to/signing.key（默认不打签名）
set -euo pipefail
umask 077

PLUGIN_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="${ZTEPLUS_ROOT:-$(cd "$PLUGIN_DIR/../.." && pwd)}"
GO_ROOT="$REPO_ROOT/src/zteplus"
VERIFY_PY="$REPO_ROOT/tools/verify_rpkg.py"
SIGN_KEY="${RPKG_KEY:-${RPKG_SIGN_KEY:-}}"
PUB_KEY="${RPKG_PUB:-${RPKG_PUB_KEY:-}}"

scratch="$(mktemp -d)"
trap 'rm -rf -- "$scratch"' EXIT

if [[ -x "$GO_ROOT/../../dist/rpkg" ]]; then
  RPKG="$GO_ROOT/../../dist/rpkg"
elif command -v rpkg >/dev/null 2>&1; then
  RPKG="$(command -v rpkg)"
else
  (cd "$GO_ROOT" && GOPROXY=off GOSUMDB=off GOTOOLCHAIN=local GOTELEMETRY=off \
    go build -trimpath -buildvcs=false -o "$scratch/rpkg" ./cmd/rpkg)
  RPKG="$scratch/rpkg"
fi

VERSION="$(python3 -I -c 'import json,sys; print(json.load(open(sys.argv[1], encoding="utf-8"))["version"])' "$PLUGIN_DIR/manifest.json")"
OUT="${1:-$PLUGIN_DIR/dist/net-topology-${VERSION}-any.rpkg}"
mkdir -p "$(dirname "$OUT")"

# 暂存目录：只放插件运行时文件，README/docs/dev 不进包
STAGE="$scratch/net-topology"
mkdir -p "$STAGE"
cp "$PLUGIN_DIR/manifest.json" "$STAGE/manifest.json"
cp -r "$PLUGIN_DIR/bin" "$PLUGIN_DIR/app" "$PLUGIN_DIR/web" "$PLUGIN_DIR/assets" "$STAGE/"
chmod +x "$STAGE/bin/run.sh"

PACK_ARGS=(pack -dir "$STAGE" -out "$OUT")
if [[ -n "$SIGN_KEY" ]]; then
  PACK_ARGS+=(-key "$SIGN_KEY")
fi
"$RPKG" lint -dir "$STAGE" > "$scratch/lint.json"
"$RPKG" "${PACK_ARGS[@]}" > "$scratch/pack.json"
VERIFY_ARGS=(verify -in "$OUT")
PY_VERIFY_ARGS=(--in "$OUT")
if [[ -n "$PUB_KEY" ]]; then
  VERIFY_ARGS+=(-pub "$PUB_KEY")
  PY_VERIFY_ARGS+=(--pub "$PUB_KEY")
fi
if [[ -f "$VERIFY_PY" ]]; then
  python3 -I "$VERIFY_PY" "${PY_VERIFY_ARGS[@]}" > "$scratch/verify.json"
fi
"$RPKG" "${VERIFY_ARGS[@]}" > "$scratch/verify-go.json"

python3 -I - "$OUT" "$scratch/pack.json" <<'PY'
import json, sys, os
out = sys.argv[1]
info = json.load(open(sys.argv[2], encoding="utf-8"))
print("packed: %s (%d B, expanded %d B)" % (out, info["package_bytes"], info["expanded_bytes"]))
print("sha256:", info["package_sha256"])
PY
