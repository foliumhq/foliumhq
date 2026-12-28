# server

`bun run dev` starts Postgres in Docker, runs the migrations and serves the API. `.env.development` has everything it needs. Put your own values in `.env.local`:

- `PUBLIC_URL`: the address you open the dashboard on. Sign-in only works from there
- `API_URL`: the address servers use to reach Folium, when it isn't `PUBLIC_URL`
- `BOAT_API_KEY`: turns on repo builds. Each build runs in its own [Boat](https://boat.dev) virtual machine, which gets no secrets and is deleted afterwards. Make the key with `boat api-key create folium --actions sandbox.create,sandbox.read,sandbox.delete-own,exec,host`
- `BUILD_EMAILS`: who can deploy a repo, separated by commas, or `*` for everyone. Without it, nobody can. A listed email also has to be verified, which GitHub sign-in does and email sign-up doesn't, so use `*` in development
- `APPS_DOMAIN` and `CLOUDFLARE_API_TOKEN`: give each site a free address, like `my-repo.<APPS_DOMAIN>`. The domain has to be on Cloudflare. The token needs Zone Read and DNS Edit on that domain, and Cloudflare Tunnel Edit on the account
- `GITHUB_TOKEN`: raises GitHub's limit from 60 to 5,000 requests an hour
- `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`: turn on GitHub sign-in

Sites are served through a [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/) opened by each server, so servers need no public IP and no open ports. A free Cloudflare plan fits 200 sites. A person's own domain points straight at their server instead, which gets the certificate itself and needs ports 80 and 443 open.

Servers download the daemon from here, so build it first: `cargo build --release` in `apps/daemon`.
