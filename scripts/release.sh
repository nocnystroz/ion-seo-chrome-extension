#!/usr/bin/env bash
# Wydanie: testy → ZIP → tag + push → GitHub Release → Chrome Web Store (przez serwer).
# Użycie:  CWS_SSH=user@host ./scripts/release.sh            # szkic w CWS (bez recenzji)
#          CWS_SSH=user@host ./scripts/release.sh --publish  # wysyła do recenzji
# Wersję (manifest.json + package.json) podbij i zacommituj wcześniej.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

: "${CWS_SSH:?Ustaw CWS_SSH=user@host}"
FLAG="${1:-}"
[[ -z "$FLAG" || "$FLAG" == "--publish" ]] || { echo "Nieznana opcja: $FLAG" >&2; exit 1; }
[[ "$(git branch --show-current)" == main ]] || { echo "Wydanie tylko z main." >&2; exit 1; }
[[ -z "$(git status --porcelain)" ]] || { echo "Drzewo robocze nie jest czyste." >&2; exit 1; }

VERSION="$(node -p "require('./manifest.json').version")"
ZIP="dist/ion-seo-v$VERSION.zip"
git rev-parse -q --verify "refs/tags/v$VERSION" >/dev/null && { echo "Tag v$VERSION już istnieje." >&2; exit 1; }
git ls-remote --exit-code --tags origin "refs/tags/v$VERSION" >/dev/null 2>&1 && { echo "Tag v$VERSION już jest na origin." >&2; exit 1; }

npm test
./scripts/build-zip.sh
[[ -f "$ZIP" ]] || { echo "Brak $ZIP po build-zip.sh." >&2; exit 1; }

# Najpierw main (odrzucony push = nic nie zostaje), dopiero potem tag — bez osieroconego lokalnego tagu przy błędzie.
git push origin main
git tag -a "v$VERSION" -m "Ion SEO $VERSION"
git push origin "v$VERSION"
gh release create "v$VERSION" "$ZIP" --title "Ion SEO $VERSION" --generate-notes

REMOTE="claude_files/mcp_servers_conf/cws-publish"
scp -q "$ZIP" "$CWS_SSH:$REMOTE/"
ssh "$CWS_SSH" "cd $REMOTE && python3 cws_publish.py upload ion-seo ion-seo-v$VERSION.zip $FLAG"
