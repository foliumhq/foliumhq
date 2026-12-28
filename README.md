# foliumhq

Bun + Turborepo, scaffolded with [Better T Stack](https://better-t-stack.dev). The backend is [Effect](https://effect.website).

- `apps/server`: the HTTP API, on port 3000
- `apps/dashboard`: the standalone [Effect UI](https://effect.website) dashboard on port 3002
- `apps/site`: the marketing site and simulated demo on port 3004
- `apps/daemon`: the Rust daemon that runs apps on Docker
- `packages/protocol`: shared Effect schemas and Rust contract generation
- `apps/web`: the Cloudflare Worker that serves the marketing site at foliumhq.com, locally on port 3003
- `packages/ui`: the design system, see its [README](packages/ui/README.md)
- `packages/config`: the shared TypeScript config

To run two checkouts at once, give each app its own `PORT` in `apps/<app>/.env.local`.

```bash
bun install
bun run dev
bun run test
bun run e2e          # Real browser at desktop and phone widths, saves a video of each test
bun run check-types  # Types, plus Effect's own checks
bun run check        # Oxlint, Oxfmt and Knip (dead code), fixes what it can
```

## Deploy HTTP apps

Each account has a private workspace. Projects have separate canvases, service names and deployment histories. Each service runs on one server. A project can span several servers, and a server can run services from several projects in its workspace.

Generate two different random secrets with `openssl rand -hex 32` and set these values in `apps/server/.env.local`.

```dotenv
DATABASE_URL=postgres://user:password@localhost:5432/folium
BETTER_AUTH_URL=http://localhost:3002
BETTER_AUTH_SECRET=your-session-secret
FOLIUM_TOKEN=your-invite-code
```

Run `bun run dev` at the root. The API migrates Postgres at startup. The dashboard proxies `/api` to port 3000. Set `FOLIUM_API` in `apps/dashboard/.env.local` if the API uses a different address. Set `BETTER_AUTH_URL` to the exact dashboard origin.

Set `VITE_DASHBOARD_URL` when building the marketing site to enable **Sign in** and **Open workspace**. Development defaults to `http://localhost:3002`. Without a configured URL the production site links to the demo. Serve `apps/dashboard/dist` separately and proxy `/api` on that origin to the server with WebSocket upgrades enabled.

Open the [dashboard](http://localhost:3002), choose **Create account** and enter the invite code from `FOLIUM_TOKEN`. Create a project with **New project**, then choose **Connect server**. Save the server token shown once. Repeat for each new server.

Build the daemon with stable Rust. Run it on the Docker host with access to the local Docker socket. Each daemon needs its own token and persistent state directory.

```sh
cd apps/daemon
cargo build --release --locked
export FOLIUM_URL=ws://127.0.0.1:3000
export FOLIUM_DAEMON_TOKEN=your-daemon-token
export FOLIUM_STATE="$HOME/.local/state/folium"
./target/release/foliumd
```

Use HTTPS and `wss://` for remote connections. Keep all secrets private. The invite code only allows registration. **Rotate token** revokes the server's current credential. Restart that daemon with the replacement token and the same state directory.

On the project canvas, click **Add service**. Choose a server, stage a Docker image and its HTTP port, then click **Deploy** on its card. Folium selects the server automatically when there is only one. Try `nginx:alpine` on port `80`. You can use the same port for multiple services. Docker assigns each service a different loopback port on the host, which can change on redeploy.

To move a service, edit its server, stage the change and deploy. The previous container keeps serving until the destination reports healthy. An offline source daemon removes its old container when it reconnects. Moving a service starts a new container and does not copy local files or redirect traffic to its new loopback address.

To stop and remove a deployed service, open its editor and confirm **Remove service**. An offline daemon removes the container when it reconnects.

The daemon uses a local image if present or pulls a public image. Untagged images default to `latest`. Use a new tag or digest for each build. The app must return HTTP 2xx or 3xx at `/` within 30 seconds. Failed replacements leave the previous container running.

Postgres keeps every approved revision. A new subscriber gets the current snapshot, then changes after commit. A reconnect skips superseded revisions per service. Docker events wake the daemon when a live container exits.

### Upgrading a shared installation

When upgrading from project-level placement, rebuild and restart each daemon before moving services so it can retire old containers. Existing services keep their server and revision. Keep each state directory with its original server.

Existing accounts get separate workspaces. Previously shared services have no recorded owner. They stay hidden and the old daemon cannot sync until an operator assigns them. Running containers keep serving.

To import them, set `FOLIUM_LEGACY_OWNER_ID` to the verified owner's Better Auth user ID and `FOLIUM_DAEMON_TOKEN` to the old host token on the API for one startup. Remove both settings after the **Imported** project appears. Keep the existing state directory on the host.

### Development

Run `bun run --filter @foliumhq/protocol generate` after changing the Effect schemas. Rust derives the wire types from the generated schemas during compilation. Run `cargo test --locked` in `apps/daemon`. To exercise live queries, set `FOLIUM_TEST_DATABASE_URL` to a separate disposable database and run `bun test apps/server/src/deployment`.
