#!/usr/bin/env bash
# Pakuje aktualną wersję wtyczki Ion SEO do ZIP-a (załadowanie jako
# rozszerzenie / przyszła publikacja). Źródło: IonScrape scripts/build-zip.sh.
#
# Do paczki trafiają WYŁĄCZNIE pliki potrzebne do działania rozszerzenia
# (tablica FILES) — bez testów, docs, node_modules, package*.json.
#
# Użycie:  ./scripts/build-zip.sh
# Wynik:   dist/ion-seo-v<wersja-z-manifest.json>.zip

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DIST_DIR="$ROOT_DIR/dist"
STAGE_DIR="$(mktemp -d)"
trap 'rm -rf "$STAGE_DIR"' EXIT

cd "$ROOT_DIR"

if [ ! -f manifest.json ]; then
  echo "Błąd: nie znaleziono manifest.json w $ROOT_DIR" >&2
  exit 1
fi

VERSION="$(grep -m1 '"version"' manifest.json | sed -E 's/.*"version"\s*:\s*"([^"]+)".*/\1/')"
if [ -z "$VERSION" ]; then
  echo "Błąd: nie udało się odczytać wersji z manifest.json" >&2
  exit 1
fi

PKG_VERSION="$(grep -m1 '"version"' package.json | sed -E 's/.*"version"\s*:\s*"([^"]+)".*/\1/')"
if [ "$VERSION" != "$PKG_VERSION" ]; then
  echo "Błąd: wersja manifest.json ($VERSION) ≠ package.json ($PKG_VERSION)" >&2
  exit 1
fi

# Wymagane pliki i katalogi wtyczki. lib/: SheetJS (v0.1.2), Readability +
# Turndown + GFM (v0.1.4) — każda biblioteka z plikiem licencji. Nowe moduły
# v0.1.3–0.1.4 (content/rawFetch.js, content/htmlSnapshot.js, shared/httpRead.js,
# shared/htmlToMarkdown.js, shared/seo/*, popup/modules/*) leżą w katalogach z listy.
# v0.2.0 (SSR vs CSR): shared/seo/{ssrMatch,ssrClassify,wordDiff,sourceView}.js,
# shared/workers/diffWorker.js (Web Worker), popup/modules/render.js — w katalogach
# z listy; REQUIRED pilnuje, że trafiły do paczki.
# v0.3.0 (mapa AJAX): background/recorder.js, content/mutationLog.js, content/recBoot.js,
# content/main/{netHook,domHook}.js (świat MAIN), shared/seo/{correlate,netRecords}.js,
# popup/modules/network.js. Serwer testowy tests/server/ NIE trafia do paczki.
# v0.4.0 (wydajność, statusy linków, lista URL): lib/web-vitals.attribution.iife.js +
# lib/WEB-VITALS-LICENSE, content/cwv.js (wstrzykiwany na żądanie), shared/seo/{perf,urlStatus}.js,
# shared/{queue,urlList}.js, popup/modules/{perf,linkStatus,batch,urlCheck}.js.
# v0.5.0 (audyt, raport, migawki, hreflang, A11Y, narzędzia, wyniki rozszerzone): content/{devTools,auditScan}.js,
# shared/seo/{audit,auditRules,a11y,customRules,hreflang,richResults,schemaorgVocab}.js, shared/{diff,history}.js,
# shared/export/reportHtml.js, popup/report.html + reportPage.js, popup/modules/{audit,report,tools,hreflang,richResults}.js.
# scripts/build-schemaorg-vocab.js (generator słownika, uruchamiany ręcznie) NIE trafia do paczki.
# v0.6.0 (tryb zaawansowany webRequest, walidacja F-SCH-02): background/advanced.js,
# shared/seo/redirectChain.js, popup/modules/advanced.js.
# tests/server/redirectServer.js (serwer 3xx) NIE trafia do paczki.
# v1.0.0: _locales/{pl,en}/messages.json (generowane: node scripts/build-locales.js, D-95),
# LICENSE i THIRD-PARTY.md (licencje bibliotek z lib/).
# v1.0.1 (audyt UX + F-SCH-04…07): shared/{modules,icons}.js (moduły, ikony SVG), popup/modules/{ux,launcher,schemaViews}.js,
# shared/seo/schemaView.js (karty, graf, zgodność danych strukturalnych), popup/schema-views.css.
# v1.1.0 (zasoby, cache, ciasteczka, HAR-lite, „Wyłącz JS”): shared/seo/{thirdParty,resources,cacheAudit,
# cookiePatterns,cookies}.js, content/resScan.js (wstrzykiwany na żądanie), background/jsOff.js,
# popup/modules/{siteData,resources,cache,cookies,jsOff}.js. tests/server/siteDataServer.js NIE trafia do paczki.
# v1.2.0 (HAR 1.2, cache przez webRequest, Prywatność / RODO część 1): shared/seo/{har,cmp,trackers,privacy}.js,
# background/harCapture.js, content/privacyScan.js (wstrzykiwany na żądanie), popup/modules/{har,privacy}.js.
# Fixture'y tests/fixtures/privacy/ NIE trafiają do paczki.
# v1.3.0 (Prywatność / RODO część 2): shared/seo/{banner,consentTest,privacyReport}.js, popup/modules/privacyTest.js.
# v1.4.0 (treść, SERP, UA bota, T3): shared/seo/{stemPl,entities,tfidf}.js, content/serpScan.js (na żądanie),
# popup/modules/{competitors,serp,botUa}.js. Fixture'y tests/fixtures/serp/ i .github/ NIE trafiają do paczki.
# v1.4.2 (branding): assets/brand/ion301-logo.svg i ion301-logo-plate.svg (logo ion301 — NIE na MIT, LICENSE).
# v1.4.3 (konfigurowalny Przegląd): shared/{overviewLayout,overviewEditor}.js.
# v1.5.0 (raport i porównanie): shared/compare.js, popup/modules/{compare,fullAudit,longOp}.js.
# v1.8.0 („Włącz pełne możliwości”): shared/advMode.js (wspólne z Ustawieniami), popup/modules/fullMode.js.
FILES=(manifest.json _locales background content icons lib options popup shared assets LICENSE THIRD-PARTY.md)
REQUIRED=(shared/seo/ssrMatch.js shared/seo/ssrClassify.js shared/seo/wordDiff.js shared/seo/sourceView.js shared/workers/diffWorker.js popup/modules/render.js
  background/recorder.js content/mutationLog.js content/recBoot.js content/main/netHook.js content/main/domHook.js shared/seo/correlate.js shared/seo/netRecords.js popup/modules/network.js
  lib/web-vitals.attribution.iife.js lib/WEB-VITALS-LICENSE content/cwv.js shared/seo/perf.js shared/seo/urlStatus.js shared/queue.js shared/urlList.js
  popup/modules/perf.js popup/modules/linkStatus.js popup/modules/batch.js popup/modules/urlCheck.js
  content/devTools.js content/auditScan.js shared/seo/audit.js shared/seo/auditRules.js shared/seo/a11y.js shared/seo/customRules.js
  shared/seo/hreflang.js shared/seo/richResults.js shared/seo/schemaorgVocab.js shared/diff.js shared/history.js shared/export/reportHtml.js
  popup/report.html popup/reportPage.js popup/modules/audit.js popup/modules/report.js popup/modules/tools.js popup/modules/hreflang.js popup/modules/richResults.js
  background/advanced.js shared/seo/redirectChain.js popup/modules/advanced.js
  _locales/pl/messages.json _locales/en/messages.json LICENSE THIRD-PARTY.md
  shared/modules.js shared/icons.js popup/modules/ux.js popup/modules/launcher.js popup/modules/schemaViews.js shared/seo/schemaView.js popup/schema-views.css
  shared/seo/thirdParty.js shared/seo/resources.js shared/seo/cacheAudit.js shared/seo/cookiePatterns.js shared/seo/cookies.js content/resScan.js background/jsOff.js
  popup/modules/siteData.js popup/modules/resources.js popup/modules/cache.js popup/modules/cookies.js popup/modules/jsOff.js
  shared/seo/har.js shared/seo/cmp.js shared/seo/trackers.js shared/seo/privacy.js background/harCapture.js content/privacyScan.js popup/modules/har.js popup/modules/privacy.js
  shared/seo/banner.js shared/seo/consentTest.js shared/seo/privacyReport.js popup/modules/privacyTest.js
  shared/seo/stemPl.js shared/seo/entities.js shared/seo/tfidf.js content/serpScan.js popup/modules/competitors.js popup/modules/serp.js popup/modules/botUa.js
  assets/brand/ion301-logo.svg assets/brand/ion301-logo-plate.svg
  shared/overviewLayout.js shared/overviewEditor.js
  shared/compare.js popup/modules/compare.js popup/modules/fullAudit.js popup/modules/longOp.js
  shared/tooltip.js
  shared/seo/aeo.js shared/seo/langDetect.js shared/seo/ruleDocs.js
  shared/seo/loadPath.js
  shared/advMode.js popup/modules/fullMode.js
  content/quickShow.js
  shared/seo/techRules.js shared/seo/tech.js shared/seo/techDb.js shared/seo/techCollect.js shared/workers/techWorker.js popup/modules/tech.js
  shared/seo/blockList.js background/blocker.js popup/modules/blocker.js
  shared/rating.js
  shared/i18n/de.js shared/i18n/fr.js shared/i18n/es.js _locales/de/messages.json _locales/fr/messages.json _locales/es/messages.json
  shared/i18n/pt.js shared/i18n/it.js _locales/pt_BR/messages.json _locales/pt_PT/messages.json _locales/it/messages.json)

# _locales muszą odpowiadać shared/strings.js (inaczej paczka miałaby stary opis).
if ! node scripts/build-locales.js --check >/dev/null; then
  echo "Błąd: _locales nieaktualne — uruchom: node scripts/build-locales.js" >&2
  exit 1
fi

for item in "${FILES[@]}"; do
  if [ ! -e "$item" ]; then
    echo "Błąd: brak spodziewanego pliku/katalogu: $item" >&2
    exit 1
  fi
done

# v1.6.3 (WK-13, D-241): lista plików jest jawna i posortowana — z `git ls-files` ograniczonego do FILES (w repozytorium) albo
# z `find` (kopia bez .git). Nieśledzone pliki w pakowanych katalogach (np. core.js.bak, notes.txt) zatrzymują build,
# a nie lądują po cichu w ZIP-ie.
JUNK_RE='(\.(bak|orig|rej|swp|swo|tmp|log)$|~$|(^|/)(notes|todo)\.txt$|(^|/)\.DS_Store$|(^|/)Thumbs\.db$)'
if command -v git >/dev/null 2>&1 && git rev-parse --git-dir >/dev/null 2>&1; then
  UNTRACKED="$(git ls-files --others --exclude-standard -- "${FILES[@]}" || true)"
  if [ -n "$UNTRACKED" ]; then
    echo "Błąd: nieśledzone pliki w pakowanych katalogach (dodaj do repozytorium albo usuń):" >&2
    echo "$UNTRACKED" >&2
    exit 1
  fi
  LIST="$(git ls-files -- "${FILES[@]}" | LC_ALL=C sort)"
else
  LIST="$(find "${FILES[@]}" -type f | LC_ALL=C sort)"
fi
JUNK="$(printf '%s\n' "$LIST" | grep -E "$JUNK_RE" || true)"
if [ -n "$JUNK" ]; then
  echo "Błąd: w pakowanych katalogach są pliki tymczasowe / notatki:" >&2
  echo "$JUNK" >&2
  exit 1
fi

# Kopia do katalogu pośredniego w tej samej kolejności, ze stałymi uprawnieniami i czasem — ten sam skrót przy każdym buildzie.
EPOCH_DATE="${SOURCE_DATE_EPOCH:+@$SOURCE_DATE_EPOCH}"
EPOCH_DATE="${EPOCH_DATE:-2026-01-01 00:00:00}"
while IFS= read -r f; do
  [ -z "$f" ] && continue
  case "$(basename "$f")" in .DS_Store|Thumbs.db) continue ;; esac
  mkdir -p "$STAGE_DIR/$(dirname "$f")"
  cp "$f" "$STAGE_DIR/$f"
  chmod 644 "$STAGE_DIR/$f"
  touch -d "$EPOCH_DATE" "$STAGE_DIR/$f"
done <<< "$LIST"

for f in "${REQUIRED[@]}"; do
  if [ ! -f "$STAGE_DIR/$f" ]; then
    echo "Błąd: w paczce brak $f" >&2
    exit 1
  fi
done

mkdir -p "$DIST_DIR"

ZIP_NAME="ion-seo-v${VERSION}.zip"
ZIP_PATH="$DIST_DIR/$ZIP_NAME"
rm -f "$ZIP_PATH"

(
  cd "$STAGE_DIR"
  find . -type f | sed 's|^\./||' | LC_ALL=C sort | zip -X -q "$ZIP_PATH" -@
)

# Kontrola zawartości: nic z repozytorium deweloperskiego nie może trafić do paczki.
FORBIDDEN="$(unzip -Z1 "$ZIP_PATH" | grep -E '^(tests|docs|node_modules|scripts|dist)/|^package(-lock)?\.json$|^(README|ROADMAP)\.md$|(^|/)\.' || true)"
if [ -n "$FORBIDDEN" ]; then
  echo "Błąd: w paczce są pliki deweloperskie:" >&2
  echo "$FORBIDDEN" >&2
  rm -f "$ZIP_PATH"
  exit 1
fi

echo "Gotowe: $ZIP_PATH"
unzip -l "$ZIP_PATH"
