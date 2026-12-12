#!/bin/sh
# Deploys only the site files (not .git, docs or this script) to the get.wordy.info Netlify site.
set -e
cd "$(dirname "$0")"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cp index.html i18n.js _redirects "$tmp"/
cp -R assets "$tmp"/assets
netlify deploy --site c946f91f-2735-4bc2-9e8d-4c8489a2ce94 --dir "$tmp" "$@"
