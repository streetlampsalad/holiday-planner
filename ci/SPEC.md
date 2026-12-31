# Spec: continuous integration

Status: in force. The owner asked for it, and allows a pull request to be merged once CI passes.

## Purpose

Every change is checked the same way by GitHub and by whoever made it, so an agent can prove its own
work before and after pushing.

## Scope

In scope: running the checks the repository already has. Not in scope: app lint, type checks, tests,
traceability and the Docker build of the app. They join CI when the app exists (see "Later").

## Requirements

### CI-1 Runs on every change

CI runs on every pull request into `main`, on every push to `main`, and on request.

- **Accept:** a pull request shows a check named `CI`.

### CI-2 One command, the same everywhere

`bash ci/run.sh [base-commit]` runs every check, prints one result line for each, and exits non-zero
if any failed. One failure does not stop the others. CI runs this command and nothing else decides
the result. It needs git, bash, Python 3 and Docker.

- **Accept:** `bash ci/test.sh` passes.

### CI-3 What is checked

| Name | Applies to | Must contain | Check |
| --- | --- | --- | --- |
| `ci` | `ci/` | `ci/test.sh` | tests of `ci/run.sh` itself |
| `workflows` | `.github/workflows/` | `.github/workflows/ci.yml` | [actionlint](https://github.com/rhysd/actionlint) |
| `specs` | `specs/` | `specs/check.py` | `python3 specs/check.py` |
| `design-system` | `design-system/` | `design-system/Dockerfile` | build the image, then run it |

- **Accept:** each row has a result line in the CI log.

### CI-4 Nothing is skipped silently

A check's folder can be absent while its pull request is still open. It must never disappear.

| Folder | Result |
| --- | --- |
| Present, with the file it must contain | runs: `PASS` or `FAIL` |
| Present, without that file | `FAIL` |
| Absent, but present in the base commit | `FAIL` |
| Absent here and in the base commit | `NOT HERE YET`, also raised as a notice on the run |

The base commit is the pull request's base, or the commit before a push. If one is given but cannot
be read, the run fails.

- **Accept:** `ci/test.sh` covers every row and the unreadable base.

## Later

When the app exists, `docker compose run --rm verify` (platform spec, PLAT-3) becomes a check here.
Change this spec first.
