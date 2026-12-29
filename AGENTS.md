# Folium

Folium deploys apps to servers you already own. A project is a canvas: you see your services, where they run and how they connect, and you change them there. The live app and `folium` CLI deploy real repos, databases and images to your servers; the landing page demo runs on in-memory data.

## What we never trade away

- **Your servers.** We don't sell compute. Folium has to work on any machine the user brings.
- **Fewest clicks.** Deploying a repo or a database needs no setup. If we can work it out, we don't ask.
- **No networking homework.** Servers find each other with no open ports. Domains and certificates just work.
- **It survives us.** Apps keep serving when a server dies, or when Folium does.
- **Open source.** Self-hosting is free.
- **People and agents.** Anything a person can do on the canvas, an agent can do too.

## A note from Thalles

I like software that is fast, plain and obvious. Build the smallest thing that solves the real problem, and delete what stops earning its place. If a screen needs a paragraph to explain it, fix the screen. I read every diff, so write code I'd believe I typed.

Think of this repo as a Michelin kitchen, not a software factory. That's Poteto's picture: a factory makes the same thing over and over, a kitchen cares about every plate. You're the cooks. I'm the head chef: I don't cook every dish, but I answer for what leaves the kitchen. Most of my job is the kitchen itself, meaning the tools, the stations and the checks.

So I care a lot about how it feels to work here, for agents as much as for people. You should be free to think about the problem, not about how to survive a bad library, tool or CLI. If one keeps getting in the way, don't fight it and don't document the workaround. Say so, and propose building our own.

Poteto's team did this: agents kept misusing `useEffect`, so they banned it and built their own framework. "Anything that requires nuance to use well often leads to slop." We took the same idea from them for code comments: agents kept writing useless ones, so lint bans them all.

Be ambitious. With LLMs, what took days now takes hours, so don't settle for the timid fix because the right one looks big. The exception is when I'm clearly in a rush to ship.

Style belongs to the linter and the formatter, not to this file. If you want a new code rule, add it there. If a rule fights the task, say so before you break it.

## Working here

- One thread, one worktree. Never write to another checkout, `main` included: if you're in the main one, move to a worktree first. Commit instead of `git stash`, because every worktree shares the stash.
- Before writing Effect code, read `node_modules/effect/AGENTS.md` in the package you're in. It matches the installed version, and what you remember probably doesn't.
- The UI is Effect UI, not React. That guide links to its docs. Only `apps/docs` is React, because Fumadocs is.
- Copy the shape of the nearest feature before inventing one.
- Add a test only for a realistic bug that types, lint and the other tests miss and that we'd drop work to fix. Adding none is fine. Don't test copy, styling, that a mock was called, or the same case at two layers.
- Reviewing a PR? Hold every new test to that rule, and ask to delete the ones that fail it. Ask for a new test only if you can name the bug it would catch.
- Before you finish, run `bun run check`, `bun run lint`, `bun run check-types`, `bun run test` and `bun run e2e`.
- If you touch the UI, show the change in a video on the PR: `gh pr create --attach <file>`. `bun run e2e` saves one per test in `apps/web/.e2e/results`. CI fails without it.
