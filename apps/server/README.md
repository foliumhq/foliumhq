# server

`bun run dev` starts Postgres in Docker, runs the migrations and serves the API. `.env.development` has everything it needs. Put your own values in `.env.local`:

- `PUBLIC_URL`: the address you open the dashboard on. Sign-in only works from there
- `API_URL`: the address servers use to reach Folium, when it isn't `PUBLIC_URL`
- `BOAT_API_KEY`: turns on repo builds. Each build runs in its own [Boat](https://boat.dev) virtual machine, which gets the service’s variables and is deleted afterwards. Make the key with `boat api-key create folium --actions sandbox.create,sandbox.read,sandbox.delete-own,exec,host`
- `BUILD_EMAILS`: who can deploy a repo, separated by commas, or `*` for everyone. Without it, nobody can. A listed email also has to be verified, which GitHub sign-in does and email sign-up doesn't, so use `*` in development
- `APPS_DOMAIN` and `CLOUDFLARE_API_TOKEN`: give each site a free address, like `my-repo.<APPS_DOMAIN>`. The domain has to be on Cloudflare. The token needs Zone Read and DNS Edit on that domain, and Cloudflare Tunnel Edit on the account
- `GITHUB_TOKEN`: raises GitHub's limit from 60 to 5,000 requests an hour
- `DASHBOARD_PATH`: the folder with the built dashboard, `dist` and `dist-server`. Without it, only the API is served
- `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`: turn on GitHub sign-in

Sites are served through a [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/) opened by each server, so servers need no public IP and no open ports. A free Cloudflare plan fits 200 sites. A person's own domain points straight at their server instead, which gets the certificate itself and needs ports 80 and 443 open.

## Variables

A variable can use another service's value: `API_URL=${{api.PRIVATE_URL}}`. It can sit inside other text, and it only finds services in the same project. Connecting an app to a database writes one: `DATABASE_URL=${{postgres.DATABASE_URL}}`.

| Service       | Offers                                                              |
| ------------- | ------------------------------------------------------------------- |
| Any           | its own variables, `PRIVATE_HOST`, and `PRIVATE_PORT` if it's known |
| App with port | `PRIVATE_URL`                                                       |
| Postgres      | `DATABASE_URL`, `USER`, `PASSWORD`, `DATABASE`                      |
| Redis         | `REDIS_URL`, `USER`, `PASSWORD`                                     |

- References are filled in when a deployment starts, and the deployment keeps the result. When a value changes, every service that uses it redeploys the commit it already runs
- Services reach each other only on the same server, so an app goes where the database it uses is
- Variables are there during the build, but private addresses aren't: run migrations when the app starts, not when it builds
- Builds get variables as [build secrets](https://docs.docker.com/build/building/secrets/), so they stay out of the image. A `Dockerfile` reads one with `RUN --mount=type=secret,id=NAME,env=NAME`. Names that end up in the browser anyway (`NEXT_PUBLIC_`, `NUXT_PUBLIC_`, `PUBLIC_`, `REACT_APP_`, `VITE_`) also work as `ARG`

Servers download the daemon from here, so build it first: `cargo build --release` in `apps/daemon`.

## Run Folium on Folium

The `Dockerfile` at the root of the repo builds one image with the API, the dashboard and the daemon, on port 3000. It runs on any machine with Docker, and Folium can deploy it like any other repo:

1. Start the image by hand on the server with `API_URL=http://localhost:3000`, and add that server from the dashboard
2. Deploy the Folium repo and give it a domain. Paste the same variables without `API_URL`, and with `PUBLIC_URL` set to that domain
3. Set `FOLIUM_URL` in `/etc/folium/env` to that domain, restart `foliumd`, and stop the copy you started

From then on, Redeploy updates Folium. The old version serves until the new one opens its port, which it does only after its migrations. Both use the same database for a moment, so a migration can't remove what the old version still reads.

Keep Folium's own Postgres outside of Folium, and connect to it directly, not through a transaction pooler: live queries use `LISTEN`. If Folium ever breaks itself, step 1 brings it back.
