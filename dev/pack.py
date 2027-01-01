"""打包脚本：把插件运行时文件复制到临时目录（排除 README / docs / dev 等仓库文件），调用 rpkg pack 生成发布包。

用法：python dev/pack.py <rpkg 可执行文件路径> [输出 .rpkg 路径]
说明：README.md 只留在仓库，不进安装包（与官方插件 pack.sh 只打包 manifest/bin/app/web/assets 的约定一致）。
"""
import os, shutil, subprocess, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
SRC = ROOT
DIST = os.path.join(ROOT, "dist")
EXCLUDE = {"README.md", "docs", "dev", ".github", "LICENSE", ".gitignore", "pack.sh", "verify.sh", "dist"}

def main():
    rpkg = sys.argv[1] if len(sys.argv) > 1 else os.path.join(DIST, "rpkg.exe")
    manifest = open(os.path.join(SRC, "manifest.json"), encoding="utf-8").read()
    version = __import__("json").loads(manifest)["version"]
    out = sys.argv[2] if len(sys.argv) > 2 else os.path.join(DIST, "net-topology-%s-any.rpkg" % version)
    os.makedirs(DIST, exist_ok=True)
    tmp = tempfile.mkdtemp(prefix="net-topology-pack-")
    try:
        stage = os.path.join(tmp, "net-topology")
        shutil.copytree(SRC, stage, ignore=lambda d, names: [n for n in names if d == SRC and n in EXCLUDE])
        r = subprocess.run([rpkg, "lint", "-dir", stage], capture_output=True, text=True)
        if r.returncode != 0 or '"valid": true' not in r.stdout:
            print(r.stdout[-2000:]); print(r.stderr[-2000:]); sys.exit("lint failed")
        r = subprocess.run([rpkg, "pack", "-dir", stage, "-out", out], capture_output=True, text=True)
        if r.returncode != 0:
            print(r.stdout[-2000:]); print(r.stderr[-2000:]); sys.exit("pack failed")
        import json, re
        info = json.loads(r.stdout)
        print("packed:", out)
        print("package_bytes:", info.get("package_bytes"), "expanded_bytes:", info.get("expanded_bytes"), "sha256:", info.get("package_sha256"))
    finally:
        shutil.rmtree(tmp, ignore_errors=True)

if __name__ == "__main__":
    main()
