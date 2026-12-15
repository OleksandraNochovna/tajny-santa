#!/bin/sh
# Buduje kopię strony z udawanym serwerem (tests/podglad.js) do folderu podanego jako argument.
set -e
SRC="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$1"
[ -n "$OUT" ] || { echo "Użycie: $0 folder_docelowy"; exit 1; }
rm -rf "$OUT"; mkdir -p "$OUT/js"
cp -r "$SRC/css" "$SRC/fonts" "$SRC/img" "$SRC/lib" "$OUT/"
cp "$SRC/js/app.js" "$OUT/js/"
cp "$SRC/tests/podglad.js" "$OUT/js/podglad.js"
sed -e 's#<script src="js/config.js"></script>##' -e 's#js/santa.js#js/podglad.js#' "$SRC/index.html" > "$OUT/index.html"
