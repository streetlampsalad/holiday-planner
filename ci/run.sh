#!/usr/bin/env bash
# Runs every check the repository has (ci/SPEC.md). Same command locally and on GitHub:
#   bash ci/run.sh [base-commit]
set -u
cd "$(git rev-parse --show-toplevel)" || exit 1

base="${1:-}"
[[ "$base" =~ ^0*$ ]] && base="" # none given, or a push that created the branch
if [ -n "$base" ] && ! git cat-file -e "$base^{commit}" 2>/dev/null; then
  echo "FAIL  cannot read base commit $base (is the checkout shallow?)"
  exit 1
fi

failed=0
results=()

result() {
  results+=("$1")
  echo "$1"
}

# check <name> <folder> <file it must contain> <function that runs it>
check() {
  local name="$1" dir="$2" entry="$3" run="$4"
  echo
  echo "== $name"
  if [ -d "$dir" ]; then
    if [ ! -f "$entry" ]; then
      result "FAIL          $name: $entry is missing"
      failed=1
    elif "$run"; then
      result "PASS          $name"
    else
      result "FAIL          $name"
      failed=1
    fi
  elif [ -n "$base" ] && git cat-file -e "$base:$dir" 2>/dev/null; then
    result "FAIL          $name: $dir/ was removed since the base commit"
    failed=1
  else
    result "NOT HERE YET  $name: there is no $dir/ on this branch"
    if [ "${GITHUB_ACTIONS:-}" = true ]; then
      echo "::notice::$name did not run: there is no $dir/ on this branch yet"
    fi
  fi
}

ci_tests() { bash ci/test.sh; }
workflow_lint() { docker run --rm -v "$PWD:/repo:ro" -w /repo rhysd/actionlint:1.7.12 -color; }
spec_check() { python3 specs/check.py; }
design_check() {
  docker build -t holiday-planner-design design-system &&
    docker run --rm holiday-planner-design
}

app_check() {
  bash ci/app.sh
}

check ci ci ci/test.sh ci_tests
check workflows .github/workflows .github/workflows/ci.yml workflow_lint
check specs specs specs/check.py spec_check
check design-system design-system design-system/Dockerfile design_check
check app app app/package.json app_check

echo
printf '%s\n' "${results[@]}"
if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  {
    echo '```'
    printf '%s\n' "${results[@]}"
    echo '```'
  } >>"$GITHUB_STEP_SUMMARY"
fi
exit "$failed"
