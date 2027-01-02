---
name: folium
description: >
  Use when the user mentions Folium or the `folium` command, or asks to deploy,
  redeploy, debug or configure an app, database, domain or server on Folium,
  which runs apps on servers the user already owns.
allowed-tools: Bash(folium:*)
---

# Folium

Folium deploys apps to servers the user owns. A **project** holds **services**:
apps built from a GitHub repo, Docker images, and databases. Each runs on one of
the user's **servers**.

The CLI describes itself, so this file lists no flags. Run `folium --help`, and
`folium <command> --help` before a command you haven't used.

## How it answers you

- stdout is one line of JSON. `folium logs` prints one object per line.
- A failure exits with 1 and prints `{"error":{"code","message","next"}}` to
  stderr. `next` has the commands that help. Run one only if it fits the task.
- Nothing asks questions, and nothing asks for confirmation either. Check with
  the user before `env push`, `env remove`, `domains remove`, `projects delete`,
  `move`, `delete`, `servers delete`, `organizations delete` or `members remove`.

## Log in

`folium login` returns a `url`, a `code` and a `next` command. Give the user the
url and the code so they can type it in their browser, then run `next`: it waits
until they approve. Never approve it for them.

## Deploy and fix

1. `folium list` shows what is there. Start here.
2. `folium deploy` deploys the repo of the current folder. It takes what is on
   GitHub, so commit and push first, with the user's permission. After that, a
   push to the service's branch deploys it by itself.
3. It waits until the app is live or failed. A build can take minutes: use a
   long timeout, or `--no-wait` and then `folium list`.
4. On `deploy_failed`, read `folium logs <service>`, fix the code, push, and
   deploy again. `folium deployments <service>` lists the earlier ones. The last
   line of a failed deployment's logs says why it failed.
5. On `no_server`, no server can run it. `folium servers add` prints a command
   the user runs as root on their machine.

After a push, GitHub shows a `Folium / <service>` check on that commit, not on
the pull request once it's merged:
`gh api repos/<owner>/<repo>/commits/<sha>/check-runs`. When it fails, its
`output.summary` has the `folium logs` command to run. No check can mean that
the GitHub account that deployed the service can't write to the repo: use
`folium list` then.

For a private repo, `folium repos add` prints a page where the user picks which
repos Folium can see.

## Projects

With several projects, commands need `--project <name>`. `folium projects list`
shows them, and `folium projects create <name>` starts a new one.

Projects and servers belong to an **organization**. With several, commands that
create a project or handle servers, members or plans need
`--organization <name>`. `folium organizations list` shows them.
`folium members invite` prints a link that lets one person see and change
everything in it: only make one when the user asks.

On hosted Folium, an organization's plan limits how many servers it can connect.
`folium plan show` shows it. `folium plan change <plan>` prints a page where the
user pays or confirms: give them the link, and never confirm it for them.

## Variables

`folium env suggestions` lists the variables a service's code reads that aren't
set yet, and where. It's a guess from the code: some are optional. Check the
place before you ask the user for a value.

`folium env list` shows names only. `folium env pull` writes the values to a
file: don't print them. Changing a variable redeploys the commit that is live,
and every service that uses the value. Only `folium redeploy` and
`folium deploy` take new code.

To use a database, run `folium connect <service> <database>`: it sets
`DATABASE_URL` or `REDIS_URL`. A variable can use any value of another service in
the project, like `API_URL=${{api.PRIVATE_URL}}`. `folium env references` lists
them. Quote them with single quotes in a shell. `env pull` keeps references as
written, so the file has no database password.

`folium query <database> "<query>"` runs SQL on Postgres or commands on Redis. It
runs as the database's admin and can't be undone: ask the user before you change
or delete data. It returns up to 1,000 rows, so add a `limit`.

Services in a project reach each other at `<service>.folium.internal`, or just
`<service>`. `internalAddress` in `folium list --json` has the port too. It's null
until the service is live, or if it has no port. It doesn't work during a build: run
migrations when the app starts.

## Reach a service from outside

Websites and APIs get a domain: `folium domains add`. Anything else that speaks
TCP or UDP gets a public address with `folium ports open <service> <port>`. It
puts the app on the internet, so only open one when the user asks. Databases
can't have one.

Apps from a repo may also get a free address. `folium domains remove` takes it
off, and the app stays without it on later deploys. For 30 days, only the same
organization can add it back with `folium domains add`; after that, anyone can
get it.

## Keep files

Each deploy starts from a clean copy. `folium volumes set <service> /data` keeps
a folder, and `--file` keeps one file, like a config file that can't be in the
repo. Then `folium volumes push <service> <file>` puts a file there and redeploys,
and `pull` copies one back. Files can have secrets: don't print them. `push`
replaces a file and `remove` deletes it for good, so ask first.

## Delete and restore

`folium delete` and `folium servers delete` can be undone for 7 days with
`folium restore` and `folium servers restore`. Without a name, those list what
can still be restored. A server with services on it answers `has_services` and
says what happens to each: show the user before you add `--with-services`. Only
a person can delete for good before the 7 days are up, on the canvas.

`folium projects delete` can't be undone. It deletes every service in the
project, including deleted ones that could still be restored.

## Everything else

`folium api` lists every call the Folium canvas makes. Read
`folium api <call> --schema` before you make one.
