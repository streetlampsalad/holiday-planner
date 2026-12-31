# Holiday Planner

An app for planning and comparing holiday ideas. Built spec first.

## How changes are checked

Run `bash ci/run.sh` before opening a pull request. It needs git, bash, Python 3 and Docker.

A pull request is merged only when CI passes and the Claude review has not failed. A review shown as
`Skipped` did not run. The rules are in [ci/SPEC.md](ci/SPEC.md).
