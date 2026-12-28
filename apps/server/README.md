# server

`bun run dev` starts Postgres in Docker, runs the migrations and serves the API. `.env.development` has everything it needs. Put your own values in `.env.local`:

- `PUBLIC_URL`: the address you open the dashboard on. Sign-in only works from there
- `API_URL`: the address servers use to reach Folium, when it isn't `PUBLIC_URL`
- `BOAT_API_KEY`: turns on repo builds. Each build runs in its own [Boat](https://boat.dev) virtual machine, which gets no secrets and is deleted afterwards. Make the key with `boat api-key create folium --actions sandbox.create,sandbox.read,sandbox.delete-own,exec,host`
- `BUILD_EMAILS`: who can deploy a repo, separated by commas, or `*` for everyone. Without it, nobody can. A listed email also has to be verified, which GitHub sign-in does and email sign-up doesn't, so use `*` in development
- `GITHUB_TOKEN`: raises GitHub's limit from 60 to 5,000 requests an hour
- `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`: turn on GitHub sign-in

Servers download the daemon from here, so build it first: `cargo build --release` in `apps/daemon`.
