# @foliumhq/cli

`folium` does from a terminal what the canvas does, for people and agents.

```bash
folium login                       # --url if you host your own Folium
folium deploy                      # the GitHub repo you're in
folium add postgres
folium connect api postgres        # gives api a DATABASE_URL
folium query postgres "select 1"   # or leave the query out to type them
folium env set api LOG_LEVEL=debug
folium logs api
```

## Install

On Linux and macOS, with nothing else installed:

```bash
curl -fsSL https://foliumhq.com/cli.sh | sh
```

Anywhere with Node 22 or later: `npm install -g @foliumhq/cli`. Run the same command again to update.

## For agents

- Output is one line of JSON when it isn't a terminal
- Nothing prompts. A failure exits with 1 and prints `{"error":{"code","message","next"}}` to stderr, where `next` has the commands to run
- `folium login` returns a link, a code for the person to type there, and a command that waits for them to approve
- `folium --help` ends with hints, and `folium api <call> --schema` prints the JSON Schema of any call in `packages/api`
- `folium agent install` writes the [skill](https://github.com/foliumhq/foliumhq/blob/main/apps/cli/skills/folium/SKILL.md) for coding agents

## Adding a command

Each command is one file next to the feature it belongs to, listed in `src/main.ts`. Read with `readNow`, print with `Output`, and fail with `CliFailure` so the error says what to run next.

## Releasing

Change `version` in `package.json`, merge it into `main`, and push a tag on `main` with that version, like `cli-v0.2.0`. The [workflow](https://github.com/foliumhq/foliumhq/blob/main/.github/workflows/release-cli.yml) requires the tag's commit to be on `main` and publishes to npm and GitHub, where [`cli.sh`](https://github.com/foliumhq/foliumhq/blob/main/apps/dashboard/public/cli.sh) downloads from.

`cli.sh` takes the latest release of this repo. If something else here gets releases too, create them with `--latest=false`.
