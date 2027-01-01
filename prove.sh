#!/usr/bin/env bash
# Asks Rattle's compiler to prove src/rules.rt, the same file that your program is built from.
# It downloads Rattle once (286 MB). GitHub runs this on every push: see .github/workflows/prove.yml.
set -euo pipefail
cd "$(dirname "$0")"
if [ "$(uname -sm)" != "Linux x86_64" ]; then
  echo "Rattle's compiler only runs on x86-64 Linux so far. Push to GitHub, and it proves your rules there for free."
  exit 1
fi
command -v bazel > /dev/null || { echo "This needs Bazel: https://bazel.build/install"; exit 1; }
# An unofficial build of anthropics/rattle at 3237c1496. Only this exact file is accepted.
url=https://github.com/Decryptu/rattle-prebuilt/releases/download/build-3237c1496/rattle-bootstrapped.tar.zst
sum=90d6f508b55c08c34d7ed2f948891975eb593b5cfc6d047a7a9200d4191fb03c
if [ ! -d .rattle/rattle ]; then
  mkdir -p .rattle
  curl -sSfL "$url" -o .rattle/rattle.tar.zst
  echo "$sum  .rattle/rattle.tar.zst" | sha256sum -c --quiet
  tar --zstd -xf .rattle/rattle.tar.zst -C .rattle
  rm .rattle/rattle.tar.zst
fi
rm -rf .rattle/work && mkdir -p .rattle/work/rules/src .rattle/work/rules/proofs
cp src/rules.rt .rattle/work/rules/src/lib.rt
cp proofs.antt .rattle/work/rules/proofs/Lib.antt
cd .rattle/work
cat > MODULE.bazel <<'END'
bazel_dep(name = "rattle")
bazel_dep(name = "rules_rust", version = "0.74.0")
local_path_override(module_name = "rattle", path = "../rattle/rattle")
END
cat > .bazelrc <<'END'
build --@rules_rust//rust/toolchain/channel=nightly
build --incompatible_strict_action_env
END
cat > rules/BUILD.bazel <<'END'
load("@rattle//bazel:rules.bzl", "rattle_library")

rattle_library(name = "rules")
END
if bazel build --disk_cache="$PWD/../cache" --color=no --curses=no --noshow_progress //rules > ../log.txt 2>&1; then
  echo "Proven, for every input:"
  grep -oE '^ *ensures [a-z_]+' ../../src/rules.rt | sed 's/ *ensures /  /'
else
  grep -E '^error|goal ' ../log.txt || tail -30 ../log.txt
  echo "Not proven. All of what Rattle said is in .rattle/log.txt."
  exit 1
fi
