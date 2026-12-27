# Folium

Folium deploys apps to servers you already own. A project is a canvas: you see your services, where they run and how they connect, and you change them there. It's early, and the workspace still runs on demo data.

## What we never trade away

- **Your servers.** We don't sell compute. Folium has to work on any machine the user brings.
- **Fewest clicks.** Deploying a repo or a database needs no setup. If we can work it out, we don't ask.
- **No networking homework.** Servers find each other with no open ports. Domains and certificates just work.
- **It survives us.** Apps keep serving when a server dies, or when Folium does.
- **Open source.** Self-hosting is free.
- **People and agents.** Anything a person can do on the canvas, an agent can do too.

## A note from Thalles

I like software that is fast, plain and obvious. Build the smallest thing that solves the real problem, and delete what stops earning its place. If a screen needs a paragraph to explain it, fix the screen. I read every diff, so write code I'd believe I typed.

Style belongs to the linter and the formatter, not to this file. If you want a new code rule, add it there. If a rule fights the task, say so before you break it.

## Working here

- Before writing Effect code, read `node_modules/effect/AGENTS.md` in the package you're in. It matches the installed version, and what you remember probably doesn't.
- The UI is Effect UI, not React. That guide links to its docs.
- Copy the shape of the nearest feature before inventing one.
- Add a test only for a realistic bug that types and lint miss and that we'd drop work to fix. Adding none is fine.
- Before you finish, run `bun run check`, `bun run check-types` and `bun run test`.
