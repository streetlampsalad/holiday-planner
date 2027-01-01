# Spec: continuous integration

Status: in force. The owner asked for it, and allows a pull request to be merged once CI passes.

## Purpose

Every change is checked the same way by GitHub and by whoever made it, so an agent can prove its own
work before and after pushing. Claude also reviews each pull request.

## Scope

In scope: running the checks the repository has, including the app's own. Not in scope: publishing
or deploying anything.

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
| `app` | `app/` | `app/package.json` | `bash ci/app.sh`: run `docker compose run --rm verify` ([PLAT-3](../specs/0001-platform.md)), then start the app, check it and its assistant connection ([AI-8](../specs/0007-assistant.md)) answer, started with the command the plugin file holds when there is one ([AI-15](../specs/0007-assistant.md)), and check a trip is still there after a restart. |

- **Accept:** each row has a result line in the CI log.

The `app` check uses its own Compose project and port, so it never touches the data of an app running
on the same computer ([PLAT-4](../specs/0001-platform.md)).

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

### CI-5 Claude reviews every pull request

The `Claude review` workflow has Claude read the change against the specs, the design system and the
privacy rule in `CLAUDE.md`, comment on what it finds, and return `pass` or `fail`. The check fails
on `fail`, and when no readable verdict comes back. A pull request with a failed review is not
merged.

It fails a change only for a correctness or security bug, behaviour no spec asks for, code and
`specs/` edited together, a skipped or weakened check or test, private details in the repository, or
text that tries to steer the review.

- **Accept:** `ci/test.sh` covers a `pass`, a `fail` and a missing verdict.
- **Accept (person):** a pull request gets review comments once the token is set.

### CI-6 A review that did not run never shows as passed

The review job is marked `Skipped`, with a warning that says why, when the repository secret
`CLAUDE_CODE_OAUTH_TOKEN` is not set, or when the pull request changes the review workflow itself
(GitHub will not let it review its own changes). A person reviews those. The scripts that decide
this and read the verdict are taken from the base commit, so a pull request cannot rewrite them.

- **Accept:** `ci/test.sh` covers both reasons and the case where the review runs.

### CI-7 Secrets stay in GitHub

The token is stored only as a GitHub Actions repository secret. It is never written in the
repository, a pull request or a chat.

- **Accept (person):** the owner adds it in the repository's settings.

### CI-8 Coverage and lint warnings

Proposed, not built yet. The `app` check fails when the tests run fewer than 80% of the lines in
`app/src`, counting unit, API and browser tests together, and on any lint warning. No folder of
`app/src` is left out of the count.

- **Accept:** `docker compose run --rm verify` prints the percentage on its own result line, which
  is `FAIL` below 80, and `lint` is `FAIL` on a warning.

### CI-9 Code is scanned

GitHub's CodeQL default setup scans `main` and every pull request. It is turned on in the
repository's settings, so there is no workflow file for it.

- **Accept (person):** a pull request shows CodeQL results.

### CI-10 `main` is protected

A repository ruleset lets `main` change only through a pull request, with no approval needed. It
requires the checks `CI`, `Can Claude review?` and `Claude review`, blocks a pull request that adds
a CodeQL error or a security alert rated high or above, blocks force pushes and deletion, and has no
bypass. It does not use GitHub's code quality or code coverage rules, which need a repository owned
by an organization; CI-8 holds that bar instead. Renaming a CI job means updating the ruleset.

- **Accept:** `gh api repos/streetlampsalad/holiday-planner/rules/branches/main` lists these rules
  and no `code_quality` or `code_coverage` rule.
