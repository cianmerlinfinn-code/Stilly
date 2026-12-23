#!/bin/sh
# Puts status.json on the flood-state branch, where the page reads it. Used by the watcher on GitHub.
set -e
cd "$1"
rm -rf .git
git init -q -b flood-state
git config user.name 'flood-watch'
git config user.email 'flood-watch@users.noreply.github.com'
git add status.json
git commit -qm 'Latest flood check'
git push -qf "https://x-access-token:${GH_TOKEN}@github.com/${GITHUB_REPOSITORY}.git" flood-state
