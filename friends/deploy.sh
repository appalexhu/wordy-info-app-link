#!/bin/sh
# Puts the friends page on its own Netlify site. Without --prod it only makes a draft address.
set -e
cd "$(dirname "$0")"
export NETLIFY_SITE_ID=cbb5bc6f-fcd8-4b8c-afe7-69fbafb37f51
form=$(netlify env:get ALERT_FORM --context production)
case "$form" in alert-????????????????*) ;; *) echo "ALERT_FORM is missing on the site"; exit 1 ;; esac
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cp -R site/. "$tmp"/
# Netlify finds the form by reading the pages. The page has a random name, like the form.
printf '<!doctype html><meta name="robots" content="noindex"><form name="%s" method="POST" data-netlify="true"><input type="hidden" name="subject"><textarea name="message"></textarea></form>' "$form" > "$tmp/$form.html"
netlify deploy --no-build --dir "$tmp" --functions netlify/functions "$@"
