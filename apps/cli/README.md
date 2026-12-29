# @foliumhq/cli

`folium` does from a terminal what the canvas does, for people and agents.

```bash
folium login                       # --url if you host your own Folium
folium deploy                      # the GitHub repo you're in
folium add postgres
folium env set api LOG_LEVEL=debug
folium logs api
```

It isn't on npm yet. From a checkout, run `bun run build` here and then `npm link`. It needs Node 22 or later.

## For agents

- Output is one line of JSON when it isn't a terminal
- Nothing prompts. A failure exits with 1 and prints `{"error":{"code","message","next"}}` to stderr, where `next` has the commands to run
- `folium login` returns a link for the person and a command that waits for them to approve
- `folium --help` ends with hints, and `folium api <call> --schema` prints the JSON Schema of any call in `packages/api`
- `folium agent install` writes the [skill](skills/folium/SKILL.md) for coding agents

## Adding a command

Each command is one file next to the feature it belongs to, listed in `src/main.ts`. Read with `readNow`, print with `Output`, and fail with `CliFailure` so the error says what to run next.
