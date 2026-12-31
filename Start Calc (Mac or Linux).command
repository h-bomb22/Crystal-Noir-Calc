#!/bin/sh
# Starts the Crystal Noir calc on http://localhost:8124 and opens it.
# Close this window (or press Ctrl+C) to stop it. Needs python3.
cd "$(dirname "$0")" || exit 1
exec python3 tools/serve.py "$@"
