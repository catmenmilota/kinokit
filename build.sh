#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
command -v node >/dev/null || { echo 'Install Node.js 22.12+ and npm first.' >&2; exit 1; }
command -v npm >/dev/null || { echo 'npm is missing from PATH.' >&2; exit 1; }
if ! npm ls --depth=0 >/dev/null 2>&1; then
  npm ci
fi
npm run build
echo "Build complete: $(pwd)/dist"
