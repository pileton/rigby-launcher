#!/usr/bin/env bash
# Build the liquid-glass React island into the Python package's static folder.
# Run from anywhere; the launcher itself needs no Node/Bun at runtime.
set -euo pipefail
cd "$(dirname "$0")"

BUN=$(command -v bun || echo "$HOME/.bun/bin/bun")
RAW=$(mktemp --suffix=.css)
trap 'rm -f "$RAW"' EXIT

"$BUN"x @tailwindcss/cli -i src/app.css -o "$RAW" --minify
python3 unwrap_layers.py "$RAW" ../rigby_launcher/static/glass.css
"$BUN" build src/glass.tsx --outfile ../rigby_launcher/static/glass.js --minify \
  --define process.env.NODE_ENV='"production"'
