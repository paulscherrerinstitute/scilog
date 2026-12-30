#!/usr/bin/env bash
set -euo pipefail

# On hosted runners the Azure mirror can spend the entire job downloading
# WebKit's system packages. Keep the runner's other mirrors and priorities.
mirrors=/etc/apt/apt-mirrors.txt
if [[ ${RUNNER_ENVIRONMENT:-} == github-hosted && -f $mirrors ]]; then
  sudo sed -i 's|://azure\.archive\.ubuntu\.com/|://archive.ubuntu.com/|g' "$mirrors"
fi

npx playwright install --with-deps "$@"
