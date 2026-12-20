#!/usr/bin/env bash
set -euo pipefail

# Fallback local LiteClient release script.
#
# Preferred release path is automated via GitHub Actions (release-please + release.yml).
# Use this script locally when you need to validate or run a release manually.
#
# Modes:
#   --check  Run all pre-flight checks and print the planned commands (read-only).
#   --dry    Run pre-flight checks, verification suite, and package/validate VSIX (no publish/tag).
#   (none)   Full release: verify, package, publish to both marketplaces, tag, and create GitHub release.

MODE="release"
case "${1:-}" in
    --dry)
        MODE="dry"
        ;;
    --check)
        MODE="check"
        ;;
    "")
        ;;
    *)
        echo "Unknown option: $1"
        echo "Usage: $0 [--dry|--check]"
        exit 1
        ;;
esac

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

step() { echo -e "\n${GREEN}> $1${NC}"; }
warn() { echo -e "${YELLOW}! $1${NC}"; }
fail() { echo -e "${RED}x $1${NC}"; exit 1; }

PREFLIGHT_ERRORS=0
check_fail() {
    echo -e "${RED}  x $1${NC}"
    PREFLIGHT_ERRORS=$((PREFLIGHT_ERRORS + 1))
}

require_command() {
    if ! command -v "$1" >/dev/null 2>&1; then
        check_fail "Required command not found: $1"
        return 1
    fi
    return 0
}

trim_blank_edges() {
    awk '
        NF { started=1 }
        started { lines[++count]=$0 }
        END {
            while (count > 0 && lines[count] == "") {
                count--
            }
            for (i = 1; i <= count; i++) {
                print lines[i]
            }
        }
    '
}

extract_changelog_section() {
    local version="$1"
    awk -v version="$version" '
        $0 ~ "^## \\[" version "\\]" {
            found=1
            next
        }
        found && /^## / {
            exit
        }
        found {
            print
        }
    ' CHANGELOG.md | trim_blank_edges
}

step "Reading release metadata"
VERSION=$(node -p "require('./package.json').version")
TAG="v${VERSION}"
VSIX_FILE="liteclient-${VERSION}.vsix"
BRANCH=$(git branch --show-current)
NOTES_FILE=$(mktemp)
cleanup() {
    rm -f "$NOTES_FILE"
    if [[ "$MODE" != "check" && -f "$VSIX_FILE" ]]; then
        rm -f "$VSIX_FILE"
    fi
}
trap cleanup EXIT

echo "  Mode:    ${MODE}"
echo "  Version: ${VERSION}"
echo "  Tag:     ${TAG}"
echo "  Branch:  ${BRANCH}"

step "Pre-flight checks"

if [[ "$BRANCH" != "main" ]]; then
    check_fail "Release must run from main. Current branch: ${BRANCH}"
fi

if [[ -n "$(git status --porcelain)" ]]; then
    check_fail "Working tree is not clean. Commit or stash changes before releasing."
fi

if git rev-parse --verify "origin/main" >/dev/null 2>&1; then
    LOCAL_HEAD=$(git rev-parse HEAD)
    REMOTE_HEAD=$(git rev-parse origin/main)
    if [[ "$LOCAL_HEAD" != "$REMOTE_HEAD" ]]; then
        check_fail "Local HEAD does not match origin/main. Push or pull before releasing."
    fi
else
    warn "origin/main ref not found locally; skipping sync check."
fi

if git rev-parse "$TAG" >/dev/null 2>&1; then
    check_fail "Local tag ${TAG} already exists."
fi

set +e
git ls-remote --exit-code --tags origin "refs/tags/${TAG}" >/dev/null 2>&1
REMOTE_TAG_STATUS=$?
set -e
if [[ "$REMOTE_TAG_STATUS" -eq 0 ]]; then
    check_fail "Remote tag ${TAG} already exists."
elif [[ "$REMOTE_TAG_STATUS" -ne 2 ]]; then
    check_fail "Could not check remote tag ${TAG}. Verify network access and origin permissions."
fi

HAS_GH=0
if require_command gh; then
    HAS_GH=1
    if gh auth status >/dev/null 2>&1; then
        if gh release view "$TAG" >/dev/null 2>&1; then
            check_fail "GitHub release ${TAG} already exists."
        fi
    else
        check_fail "GitHub CLI is not authenticated. Run: gh auth login"
    fi
fi

if ! grep -q "^## \\[${VERSION}\\]" CHANGELOG.md; then
    check_fail "CHANGELOG.md does not contain a release section for [${VERSION}]."
else
    extract_changelog_section "$VERSION" > "$NOTES_FILE"
    if [[ ! -s "$NOTES_FILE" ]]; then
        check_fail "CHANGELOG.md section for [${VERSION}] is empty."
    fi
fi

require_command node || true
require_command npm || true
require_command git || true
require_command npx || true
require_command unzip || true

if [[ "$MODE" == "release" ]]; then
    if [[ -z "${VSCE_PAT:-}" ]]; then
        check_fail "VSCE_PAT is not set. Export a VS Code Marketplace token before releasing."
    fi

    if [[ -z "${OVSX_PAT:-}" ]]; then
        check_fail "OVSX_PAT is not set. Export an Open VSX token before releasing."
    fi
else
    if [[ -z "${VSCE_PAT:-}" ]]; then
        warn "VSCE_PAT is not set (required for actual release, not needed for --${MODE})."
    fi

    if [[ -z "${OVSX_PAT:-}" ]]; then
        warn "OVSX_PAT is not set (required for actual release, not needed for --${MODE})."
    fi
fi

if [[ "$PREFLIGHT_ERRORS" -gt 0 ]]; then
    fail "Pre-flight failed with ${PREFLIGHT_ERRORS} issue(s)."
fi

echo "  Pre-flight checks passed."

if [[ "$MODE" == "check" ]]; then
    step "Planned release commands"
    echo "  [would run] npm run check"
    echo "  [would run] npm run lint"
    echo "  [would run] npm run build"
    echo "  [would run] npm test"
    echo "  [would run] npx @vscode/vsce package --no-dependencies --out ${VSIX_FILE}"
    echo "  [would run] test -s ${VSIX_FILE}"
    echo "  [would run] unzip -t ${VSIX_FILE}"
    echo "  [would run] npx @vscode/vsce publish --packagePath ${VSIX_FILE}"
    echo "  [would run] npx ovsx publish ${VSIX_FILE}"
    echo "  [would run] git tag ${TAG}"
    echo "  [would run] git push origin ${TAG}"
    echo "  [would run] gh release create ${TAG} --title ${TAG} --notes-file ${NOTES_FILE} ${VSIX_FILE}"
    echo ""
    echo "Release notes preview:"
    sed -n '1,120p' "$NOTES_FILE"
    exit 0
fi

step "Running verification"
npm run check
npm run lint
npm run build
npm test

step "Packaging extension"
npx @vscode/vsce package --no-dependencies --out "$VSIX_FILE"
if [[ ! -s "$VSIX_FILE" ]]; then
    fail "Extension package was not created or is empty: $VSIX_FILE"
fi
if ! unzip -t "$VSIX_FILE" >/dev/null; then
    fail "Extension package is not a valid VSIX archive: $VSIX_FILE"
fi

if [[ "$MODE" == "dry" ]]; then
    echo ""
    echo -e "${GREEN}Dry run succeeded for ${TAG}. Package validated (no publish or tag performed).${NC}"
    if [[ -s "$NOTES_FILE" ]]; then
        echo ""
        echo "Release notes preview:"
        sed -n '1,120p' "$NOTES_FILE"
    fi
    exit 0
fi

step "Publishing to VS Code Marketplace"
npx @vscode/vsce publish --packagePath "$VSIX_FILE"

step "Publishing to Open VSX"
npx ovsx publish "$VSIX_FILE"

step "Tagging and pushing"
git tag "$TAG"
git push origin "$TAG"

if [[ "$HAS_GH" -eq 1 ]]; then
    step "Creating GitHub release"
    gh release create "$TAG" --title "$TAG" --notes-file "$NOTES_FILE" "$VSIX_FILE"
fi

echo ""
echo -e "${GREEN}Release ${TAG} complete.${NC}"
