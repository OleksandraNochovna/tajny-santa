#!/bin/bash
cd "$(dirname "$0")"
export PATH="/usr/local/bin:/opt/homebrew/bin:$PATH"
if ! command -v node >/dev/null 2>&1; then
  echo "Najpierw zainstaluj Node.js ze strony https://nodejs.org (przycisk LTS), potem kliknij ten plik jeszcze raz."
  read -r -p "Naciśnij Enter, aby zamknąć."
  exit 1
fi
if [ ! -d node_modules/nodemailer ]; then
  echo "Pierwsze uruchomienie: przygotowuję program, chwilę to potrwa..."
  npm install --no-audit --no-fund
fi
node serwer/start.js
read -r -p "Naciśnij Enter, aby zamknąć."
