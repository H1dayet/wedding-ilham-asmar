#!/usr/bin/env sh
# Deploy the invitation to huselabs.az/ilham-asmar. Run from anywhere: sh cloudflare/deploy.sh
set -e
cd "$(dirname "$0")"
rm -rf site && mkdir -p site/ilham-asmar
cp -r ../index.html ../style.css ../script.js ../assets site/ilham-asmar/
npx --yes wrangler@latest deploy
