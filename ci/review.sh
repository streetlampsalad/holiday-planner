#!/usr/bin/env bash
# The two decisions of the Claude review workflow (ci/SPEC.md, CI-5 and CI-6).
#   review.sh gate     env HAS_TOKEN, changed file names on stdin; sets run=true|false
#   review.sh verdict  env RESULT (the review's JSON); exits 0 only for "pass"
set -u

case "${1:-}" in
  gate)
    run=true
    changed="$(cat)"
    if [ "${HAS_TOKEN:-}" != true ]; then
      run=false
      echo "::warning::Claude did not review this pull request: the repository secret CLAUDE_CODE_OAUTH_TOKEN is not set."
    elif grep -qx '.github/workflows/claude-review.yml' <<<"$changed"; then
      run=false
      echo "::warning::Claude did not review this pull request: it changes the review workflow. A person must review it."
    fi
    echo "run=$run"
    if [ -n "${GITHUB_OUTPUT:-}" ]; then
      echo "run=$run" >>"$GITHUB_OUTPUT"
    fi
    ;;
  verdict)
    echo "${RESULT:-no result}"
    verdict="$(python3 -c 'import json, os; print(json.loads(os.environ["RESULT"])["verdict"])' 2>/dev/null || echo missing)"
    if [ "$verdict" != pass ]; then
      echo "::error::Claude review verdict: $verdict. See the review comments on the pull request."
      exit 1
    fi
    ;;
  *)
    echo "usage: review.sh gate|verdict" >&2
    exit 2
    ;;
esac
