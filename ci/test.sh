#!/usr/bin/env bash
# Tests ci/run.sh against throwaway repositories (ci/SPEC.md). Each test name starts with the
# requirement it covers. Needs git, bash and Python 3; never calls Docker.
set -u
run="$(cd "$(dirname "$0")" && pwd)/run.sh"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
failed=0

# A fresh repository to run in. Sets $repo.
new_repo() {
  repo="$(mktemp -d -p "$work")"
  git -C "$repo" init -q
  commit "empty"
}

commit() {
  git -C "$repo" add -A
  git -C "$repo" -c user.name=test -c user.email=test@example.invalid commit -q --allow-empty -m "$1"
}

# add_specs <exit code of its check>
add_specs() {
  mkdir -p "$repo/specs"
  echo "raise SystemExit($1)" >"$repo/specs/check.py"
}

# expect <name> <exit code> <text in the output> [base]
expect() {
  local name="$1" want="$2" text="$3" out got
  shift 3
  out="$(cd "$repo" && env -u GITHUB_ACTIONS -u GITHUB_STEP_SUMMARY bash "$run" "$@" 2>&1)"
  got=$?
  if [ "$got" = "$want" ] && grep -qE -- "$text" <<<"$out"; then
    echo "ok   $name"
  else
    echo "FAIL $name (exit $got, wanted $want and /$text/)"
    sed 's/^/     /' <<<"$out"
    failed=1
  fi
}

new_repo
expect "CI-4: a folder that has never existed is reported, not failed" 0 'NOT HERE YET +specs'

new_repo
add_specs 0
expect "CI-3: a passing check passes" 0 'PASS +specs'

new_repo
add_specs 1
expect "CI-2: a failing check fails the run" 1 'FAIL +specs'

new_repo
add_specs 1
mkdir -p "$repo/design-system"
expect "CI-2: one failure does not stop the next check" 1 'FAIL +design-system'

new_repo
mkdir -p "$repo/specs"
echo "# x" >"$repo/specs/README.md"
expect "CI-4: a folder without its check file fails" 1 'FAIL +specs.*specs/check.py is missing'

new_repo
add_specs 0
commit "with specs"
base="$(git -C "$repo" rev-parse HEAD)"
rm -rf "$repo/specs"
commit "specs removed"
expect "CI-4: a folder removed since the base fails" 1 'FAIL +specs.*removed' "$base"

new_repo
add_specs 0
commit "with specs"
base="$(git -C "$repo" rev-parse HEAD)"
expect "CI-4: a folder kept since the base still runs" 0 'PASS +specs' "$base"

new_repo
expect "CI-4: a base that cannot be read fails" 1 'cannot read base commit' 0123456789012345678901234567890123456789

new_repo
expect "CI-4: the all-zero base of a new branch is ignored" 0 'NOT HERE YET +specs' 0000000000000000000000000000000000000000

new_repo
out="$(cd "$repo" && GITHUB_ACTIONS=true GITHUB_STEP_SUMMARY="$work/summary" bash "$run" 2>&1)"
if grep -q '^::notice::.*specs' <<<"$out" && grep -q 'NOT HERE YET.*specs' "$work/summary"; then
  echo "ok   CI-4: on GitHub a missing folder is a notice and is in the summary"
else
  echo "FAIL CI-4: on GitHub a missing folder is a notice and is in the summary"
  sed 's/^/     /' <<<"$out"
  failed=1
fi

new_repo
mkdir -p "$repo/app" "$repo/ci"
echo '{}' >"$repo/app/package.json"
echo 'exit 1' >"$repo/ci/app.sh"
mkdir -p "$repo/ci" && echo 'exit 0' >"$repo/ci/test.sh"
expect "CI-3: the app check runs ci/app.sh and fails with it" 1 'FAIL +app'

# The review's two decisions (ci/review.sh).
review="$(cd "$(dirname "$run")" && pwd)/review.sh"

# gate <name> <has token> <changed file> <run=...> [text in the output]
gate() {
  local out
  out="$(echo "$3" | env -u GITHUB_OUTPUT HAS_TOKEN="$2" bash "$review" gate 2>&1)"
  if grep -qx -- "$4" <<<"$out" && grep -q -- "${5:-run=}" <<<"$out"; then
    echo "ok   $1"
  else
    echo "FAIL $1"
    sed 's/^/     /' <<<"$out"
    failed=1
  fi
}

gate "CI-6: with a token the review runs" true README.md run=true
gate "CI-6: without a token it does not run, and says why" false README.md run=false '::warning::.*CLAUDE_CODE_OAUTH_TOKEN'
gate "CI-6: a change to the review workflow is not reviewed, and says why" true \
  .github/workflows/claude-review.yml run=false '::warning::.*person'

# verdict <name> <exit code> <result>
verdict() {
  local got
  RESULT="$3" bash "$review" verdict >/dev/null 2>&1
  got=$?
  if [ "$got" = "$2" ]; then
    echo "ok   $1"
  else
    echo "FAIL $1 (exit $got, wanted $2)"
    failed=1
  fi
}

verdict "CI-5: a pass passes" 0 '{"verdict":"pass","blocking":[]}'
verdict "CI-5: a fail fails" 1 '{"verdict":"fail","blocking":["x"]}'
verdict "CI-5: no verdict fails" 1 ''
verdict "CI-5: an unreadable verdict fails" 1 'not json'

exit "$failed"
