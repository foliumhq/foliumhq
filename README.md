# Folium

Deploy GitHub repos, Postgres, Redis and Docker images to servers you already own, from a canvas, a CLI or a coding agent. On hosted Folium, your servers need no open ports.

- [Quickstart](https://docs.foliumhq.com/quickstart): connect a server and deploy a repo on [hosted Folium](https://app.foliumhq.com). The first server is free
- [Self-hosting](https://docs.foliumhq.com/self-hosting): run Folium yourself with Docker, for free
- [Limits](https://docs.foliumhq.com/limits): what isn't supported yet

![Deploy apps to your own servers](apps/dashboard/public/assets/folium-coast.jpg)

## Working on it

Bun + Turborepo, scaffolded with [Better T Stack](https://better-t-stack.dev). The backend is [Effect](https://effect.website).

- `apps/server`: the API on port 3000: sign-in at `/api/auth`, live queries and mutations at `/rpc`. Its dev script starts Postgres with Docker; see its [README](apps/server/README.md)
- `apps/daemon`: `foliumd`, the Rust program that runs on each server and starts its containers. Its types come from `apps/server/src/daemon/protocol.ts`: run `bun run daemon:protocol` in `apps/server` after changing it
- `apps/relay`: the small Rust server that gives machines with no open ports free addresses, custom domains and public TCP and UDP ports. It gets the certificates, handles HTTPS and sends each request to the right server. A `relay-v*` tag on `main` publishes its image, and `apps/infra` runs the version in its `package.json`
- `apps/dashboard`: the site and the canvas, one [Effect UI](https://effect.website) app, on port 3002. It answers the contract from an in-memory demo (`src/api/services/demo-handlers.ts`) unless you start it with `VITE_BACKEND=live`, which sends `/api`, `/rpc` and `/install` to the server at `API_URL` (default `http://localhost:3000`)
- `apps/cli`: `folium`, the command line for people and agents, see its [README](apps/cli/README.md)
- `apps/docs`: the docs, one [Fumadocs](https://fumadocs.dev) site on port 3004. Pages are the MDX files in `content`, and it builds to static files
- `apps/web`: serves the dashboard build on port 3003 for the browser tests. foliumhq.com itself runs on Folium, deployed from the `apps/dashboard` folder
- `apps/infra`: the server, database and DNS records Folium itself runs on, as one [Alchemy](https://alchemy.run) file. In `apps/infra`, `bun run plan` shows what would change and `bun run deploy` changes it. Folium's own container isn't in it: Folium deploys that
- `packages/ui`: the design system, see its [README](packages/ui/README.md)
- `packages/live`: live queries, mutations and actions on Postgres, see its [README](packages/live/README.md)
- `packages/api`: the schemas and calls the dashboard and the server share, see its [README](packages/api/README.md)
- `packages/config`: the shared TypeScript config

To run two checkouts at once, give each app its own `PORT` in `apps/<app>/.env.local`.

```bash
bun install
bun run dev
bun run test
bun run e2e          # Real browser at desktop and phone widths, saves a video of each test
bun run check-types  # Types, plus Effect's own checks: no async, fetch, timers or process.env
bun run check        # Oxlint, Oxfmt and Knip (dead code), fixes what it can
```
