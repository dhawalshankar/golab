#!/usr/bin/env bash
# Runs bootstrap_ec2.sh with stubbed system commands to check the architecture
# selection and Caddy verification. Nothing is installed or downloaded.
# Usage: bash ec2-deployment/bootstrap_ec2_test.sh
# shellcheck disable=SC2016  # stub bodies are expanded when the stub runs

set -euo pipefail

script="$(cd "$(dirname "$0")" && pwd)/bootstrap_ec2.sh"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir "$work/bin" "$work/tmp"

stub() {
    printf '#!/usr/bin/env bash\n%s\n' "$2" > "$work/bin/$1"
    chmod +x "$work/bin/$1"
}

stub uname 'echo "$FAKE_ARCH"'
stub sudo 'echo "sudo $*" >> "$LOG"'
stub curl 'echo "curl $*" >> "$LOG"; echo fake > caddy.tar.gz'
stub tar ':'
stub go ':'
stub git ':'
stub id ':'
stub caddy ':'

fail() {
    echo "FAIL: $1" >&2
    cat "$work/out" "$work/log" >&2
    exit 1
}

# run ARCH: sets $status, writes $work/out and $work/log. The cd override stops
# the script after the Caddy step, before it touches /home/ec2-user.
run() {
    : > "$work/log"
    status=0
    FAKE_ARCH="$1" LOG="$work/log" TMPDIR="$work/tmp" PATH="$work/bin:$PATH" \
        bash -c 'cd() { [[ "$1" == /home/ec2-user* ]] && exit 0; builtin cd "$@"; }; . "$0"' \
        "$script" > "$work/out" 2>&1 || status=$?
}

for pair in x86_64:amd64 aarch64:arm64; do
    machine="${pair%:*}" arch="${pair#*:}"

    # A download that does not match the pinned checksum is never installed.
    rm -f "$work/bin/sha512sum"
    run "$machine"
    [ "$status" -ne 0 ] || fail "$machine: bad checksum accepted"
    grep -q "_linux_${arch}.tar.gz" "$work/log" || fail "$machine: wrong download"
    ! grep -q "sudo install" "$work/log" || fail "$machine: installed unverified binary"

    # A matching checksum is installed.
    stub sha512sum 'cat >> "$LOG"'
    run "$machine"
    [ "$status" -eq 0 ] || fail "$machine: bootstrap failed"
    grep -q "sudo install -m 755 caddy /usr/bin/caddy" "$work/log" || fail "$machine: not installed"
    echo "ok: $machine -> $arch"
done

run armv7l
[ "$status" -ne 0 ] || fail "armv7l: accepted"
grep -q "Unsupported CPU architecture: armv7l" "$work/out" || fail "armv7l: no message"
[ ! -s "$work/log" ] || fail "armv7l: changed the host before failing"
echo "ok: armv7l rejected"
