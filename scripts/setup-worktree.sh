#!/usr/bin/env bash
# 새 worktree를 개발할 수 있는 상태로 만든다. macOS 기본 bash 3.2에서도 실행된다.
# 명세: docs/specs/worktree-setup.md
set -euo pipefail

CDPATH='' cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
# 입력을 기다리며 멈추지 않는다.
exec </dev/null
export COREPACK_ENABLE_DOWNLOAD_PROMPT=0

fail() {
    printf 'worktree 준비 실패: %s\n' "$1" >&2
    exit "${2:-1}"
}

step() {
    printf '\n▶ %s\n' "$*"
    "$@" || fail "'$*' 명령이 끝나지 못했습니다. 위 출력을 확인하세요." "$?"
}

# 첫 번째 버전이 두 번째 버전 이상인지 비교한다.
at_least() {
    local have need i
    IFS=. read -r -a have <<<"${1%%[-+]*}"
    IFS=. read -r -a need <<<"$2"
    for i in 0 1 2; do
        [[ ${have[i]:-0} =~ ^[0-9]+$ ]] || return 1
        ((${have[i]:-0} > ${need[i]:-0})) && return 0
        ((${have[i]:-0} < ${need[i]:-0})) && return 1
    done
    return 0
}

homebrew_bins() {
    [[ $(uname -s) == Darwin ]] || return 0
    printf '%s\n' "${HOMEBREW_PREFIX:-/opt/homebrew}/bin" /opt/homebrew/bin /usr/local/bin
}

# nvm 폴더마다 .nvmrc와 같은 버전, 주 버전이 같은 가장 높은 버전 순으로 적는다.
nvm_bins() {
    local root folder version best
    for root in "${NVM_DIR:-$HOME/.nvm}/versions/node" "$HOME/.nvm/versions/node"; do
        printf '%s\n' "$root/v$nvmrc/bin"
        best=''
        for folder in "$root/v${nvmrc%%.*}".*; do
            version=${folder##*/v}
            [[ -x $folder/bin/node ]] && at_least "$version" "${best:-0}" && best=$version
        done
        [[ -z $best ]] || printf '%s\n' "$root/v$best/bin"
    done
}

supported_node() {
    local version
    version=$("$1" --version 2>/dev/null </dev/null) && at_least "${version#v}" "$node_min"
}

use_node() {
    local dir
    supported_node node && return
    while IFS= read -r dir; do
        supported_node "$dir/node" || continue
        PATH="$dir:$PATH"
        return
    done < <(
        nvm_bins
        homebrew_bins
    )
    fail "Node.js $node_min 이상이 필요합니다. nvm을 쓰면 'nvm install $nvmrc'를 실행하고, 쓰지 않으면 https://nodejs.org 에서 설치한 뒤 다시 시도하세요."
}

supported_pnpm() {
    local version
    version=$("$@" --version 2>/dev/null </dev/null) && at_least "$version" "${pnpm_version%%.*}"
}

# 빌드 스크립트도 pnpm을 부르므로 고른 pnpm을 이 실행의 PATH 맨 앞에만 둔다.
link_pnpm() {
    shim_dir=$(mktemp -d "${TMPDIR:-/tmp}/ade-setup.XXXXXX")
    trap 'rm -rf -- "$shim_dir"' EXIT
    {
        printf '#!/usr/bin/env bash\nexec'
        printf ' %q' "$@"
        printf ' "$@"\n'
    } >"$shim_dir/pnpm"
    chmod +x "$shim_dir/pnpm"
    PATH="$shim_dir:$PATH"
}

use_pnpm() {
    local dir
    supported_pnpm pnpm && return
    while IFS= read -r dir; do
        supported_pnpm "$dir/pnpm" || continue
        link_pnpm "$dir/pnpm"
        return
    done < <(
        [[ -z ${PNPM_HOME:-} ]] || printf '%s\n' "$PNPM_HOME" "$PNPM_HOME/bin"
        printf '%s\n' "${XDG_DATA_HOME:-$HOME/.local/share}/pnpm" "$HOME/Library/pnpm"
        homebrew_bins
    )
    if supported_pnpm corepack pnpm; then
        link_pnpm corepack pnpm
        return
    fi
    fail "pnpm $pnpm_version 을 쓸 수 없습니다. https://pnpm.io/installation 을 보고 설치하세요. 이미 설치했다면 PNPM_HOME과 네트워크 연결을 확인하세요."
}

[[ -n ${HOME:-} ]] || fail 'HOME 환경 변수가 필요합니다.'
node_min=$(sed -n 's/.*"node": *">=\([0-9.]*\)".*/\1/p' package.json)
pnpm_version=$(sed -n 's/.*"packageManager": *"pnpm@\([0-9.]*\).*/\1/p' package.json)
nvmrc=$(sed -n '1s/^v*\([0-9.]*\).*/\1/p' .nvmrc)
[[ -n $node_min && -n $pnpm_version && -n $nvmrc ]] ||
    fail 'package.json의 engines.node와 packageManager, .nvmrc에서 버전을 읽지 못했습니다.'

use_node
use_pnpm
export PATH
printf 'Node.js %s, pnpm %s\n' "$(node --version)" "$(pnpm --version)"

step pnpm install --frozen-lockfile
# 다른 worktree가 쓰는 브라우저 버전을 지우지 않는다.
step env PLAYWRIGHT_SKIP_BROWSER_GC=1 pnpm exec playwright install chromium
step pnpm build
step pnpm exec ade --help
