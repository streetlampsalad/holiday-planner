# Holiday Planner

An app for planning and comparing holiday ideas. It runs only on your own computer. Built spec first.

## Run it

You need [Docker Desktop](https://www.docker.com/products/docker-desktop/) running. In this folder:

```sh
docker compose up -d
```

Then open <http://localhost:8080>. The first start takes a few minutes while it builds.

| To | Run |
| --- | --- |
| Stop it | `docker compose down` |
| Update after pulling new code | `docker compose up -d --build` |
| Use another port | set `APP_PORT`, for example in a `.env` file: `APP_PORT=9000` |
| Run every check | `docker compose run --rm --build verify` |

Your trips are kept in a Docker volume on this computer, and survive stops and updates. `docker compose
down -v` deletes them. To back a trip up, open it and choose **Export**; **Import a file** on the home
page brings it back.

The map uses the free OpenFreeMap basemap over the internet. Without a connection it shows a plain
outline map, and everything else works.

## How changes are checked

Run `bash ci/run.sh` before opening a pull request. It needs git, bash, Python 3 and Docker.

A pull request is merged only when CI passes and the Claude review has not failed. A review shown as
`Skipped` did not run. The rules are in [ci/SPEC.md](ci/SPEC.md).
