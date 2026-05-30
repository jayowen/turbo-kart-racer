#!/usr/bin/env bash
# Cloudflare Pages build step.
# This is a no-bundler static game; "building" just stages the production files
# (index.html + css/ + js/ + vendor/) into dist/, leaving test/, _legacy/, and
# docs out of the deployed site. Set Pages "Build output directory" to: dist
set -euo pipefail

rm -rf dist
mkdir -p dist
cp index.html dist/
cp -R css js vendor dist/

echo "Staged $(find dist -type f | wc -l | tr -d ' ') files into dist/"
