# server

`bun run dev` starts Postgres in Docker, runs the migrations and serves the API. `.env.development` has everything it needs. Put your own values in `.env.local`:

- `PUBLIC_URL`: the address you open the dashboard on. Sign-in only works from there
- `API_URL`: the address servers use to reach Folium, when it isn't `PUBLIC_URL`
- `BOAT_API_KEY`: turns on repo builds. Each build runs in its own [Boat](https://boat.dev) virtual machine, which is deleted afterwards. It gets the service’s variables, and for a private repo a token that reads only that repo, revoked right after the clone. Make the key with `boat api-key create folium --actions sandbox.create,sandbox.read,sandbox.delete-own,exec,host`
- `BUILD_CACHE_ENDPOINT`, `BUILD_CACHE_BUCKET`, `BUILD_CACHE_ACCESS_KEY_ID` and `BUILD_CACHE_SECRET_ACCESS_KEY`: a private bucket on R2, Tigris or any S3-compatible storage. Set `BUILD_CACHE_REGION` too if the storage needs a region, like AWS S3. When a build takes over 90 seconds, its cache goes there, so the next push to that service skips what didn't change. The build machine only gets links to its own service's cache, which expire after 10 minutes. Changing a variable or the branch throws the cache away. Built images go through the same bucket: the build machine uploads the image, and the server downloads it from a link that expires after an hour. An image is deleted within a minute of its deploy ending. Give the bucket a rule that deletes files after 14 days and, unless it's on R2, one that aborts incomplete multipart uploads. Without all four, every build starts from scratch, and images go through Folium
- `BUILD_EMAILS`: limits who can deploy a repo to these emails, separated by commas. Without it, everyone who signs in can, and their builds run on your Boat key. A listed email also has to be verified, which GitHub sign-in does and email sign-up doesn't
- `APPS_DOMAIN` and `CLOUDFLARE_API_TOKEN`: give each app deployed from a repo a free address, like `my-repo.<APPS_DOMAIN>`. It needs a relay, and a DNS-only `A` record for `*.<APPS_DOMAIN>` pointing at the first one. The domain has to be on Cloudflare, because Browser Run takes the picture on each site's card. The token needs Zone Read on that domain and Browser Run Edit on the account
- `RELAY_ADDRESS` and `RELAY_SECRET`: send free addresses, people's own domains and public TCP and UDP ports through a relay, so their servers need no open ports. `RELAY_HOST` is the name shown in those ports' addresses, the relay's IP without it. With several relays, both take a list separated by commas, in the same order
- `DISCOVERY_ADDRESSES`: two STUN servers at different IPs, separated by a comma. Cloudflare's and Google's by default. They see each server's public IP and port. Set it empty to turn off discovery and the network check on install
- `GITHUB_TOKEN`: raises GitHub's limit from 60 to 5,000 requests an hour, for public repos
- `OPENROUTER_API_KEY`: lets [Jev](https://typesafe.ai) spot hostnames a machine made up, like `vps-3f2a1b9c`, so the server is named after its host instead. It sends the hostname of each new server to OpenRouter. Without it, only AWS's own hostnames, `localhost` and numbers are replaced
- `AUTUMN_SECRET_KEY` and `AUTUMN_WEBHOOK_SECRET`: turn on plans and server limits, for hosted Folium. Without them, nothing is limited. The plans get to [Autumn](https://useautumn.com) with `bun run plans:push`, and its webhook has to send `billing.updated` to `/api/billing/webhook`
- `DASHBOARD_PATH`: the folder with the built dashboard, `dist` and `dist-server`. Without it, only the API is served
- `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_PRIVATE_KEY` and `GITHUB_WEBHOOK_SECRET`: your GitHub App, if you'd rather keep it here than let Folium create it. Without the last two, GitHub only signs people in

## GitHub

GitHub sign-in, private repos and deploys on push all come from one GitHub App, which can read code, post checks on commits, and never write code. Public repos deploy without it.

On a new Folium, press **Continue with GitHub**: GitHub asks you to create the app, then which repos it can see. Folium keeps the app's keys in its database, encrypted with `AUTH_SECRET`. Only the first person to sign up can create it, and only while there are no `GITHUB_*` variables. To make an organization own the app, open `/api/github/setup?organization=<name>` instead.

- New code from a private repo deploys only for people who can read it on GitHub. Building the live commit again, like after a variable changes, and pushes use the access of whoever deployed the service last, so it stops when that person loses access
- A push deploys the services that follow that branch. In a repo with several apps, one is skipped only when every changed file is in another app's folder, so a change to shared code deploys them all
- Every deploy is a check on its commit (`src/github/report-checks.ts`), if whoever deployed the service last can write to the repo. Checks can be public, so they only contain text from `src/github/describe-check.ts`, never an error or a log as it is
- GitHub can't reach `localhost`, so pushes deploy nothing there. Set `PUBLIC_URL` to a tunnel to try it

Free addresses and people's own domains point at the relay (`apps/relay`), and each server connects out to it (`apps/daemon/src/tunnel.rs`), so servers need no public IP and no open ports. The connection is HTTP/2 over TLS 1.3, and the server only accepts the key Folium derives from `RELAY_SECRET`. The relay gets the certificates and handles HTTPS. It keeps them on the server, encrypted with a key made from `RELAY_SECRET`. Folium decides which server each domain and port goes to, and sends every relay the full list, signed and encrypted (`src/domains/send-routes.ts`). The relay saves it, so apps stay up when Folium is down. Servers only prove which server they are. Without a relay there are no free addresses, and a person's domain points straight at the server, which needs ports 80 and 443 open.

When a project has apps on more than one server, their daemons connect over WireGuard and each app finds the others by name. Folium only tells servers about each other (`src/daemon/find-mesh.ts`). To get through routers, each daemon asks two public STUN servers which address and port it has, from WireGuard's own port (`apps/daemon/src/discovery.rs`), and Folium passes that to the others. The daemon then tries each address until the other server answers (`apps/daemon/src/peers.rs`). WireGuard runs in its own Linux network namespace. Each project gets a separate Docker bridge on top, which drops everything sent to the server itself (`apps/daemon/src/link.rs`).

The install command first checks the server's network (`src/network/check-network.ts`) and refuses a new server that couldn't connect to the others. To see which clouds that happens on, and whether servers that passed really connect:

```sql
select vendor, router, count(*), count(problem) as refused from network_checks group by 1, 2 order by 3 desc;

select a.vendor, a.router, b.vendor, b.router, l.is_connected, count(*)
from server_links l join servers a on a.id = l.server_id join servers b on b.id = l.peer_id
group by 1, 2, 3, 4, 5 order by 6 desc;
```

Servers download the daemon from here, so build it first: `cargo build --release` in `apps/daemon`.

## Deleting

A deleted service or server can be restored for 7 days. `purge_at` says when it goes for good, and `src/deletion/purge-deleted.ts` checks every minute. A failed purge starts over.

The data of a database, or of a service with a volume, is a Docker volume on its server. A daemon only removes a volume that Folium names in `removedVolumes`, and Folium keeps naming it until the daemon confirms. The volumes of a server that is gone for good stay on its disk, because Folium can't reach it anymore.

## Files in volumes

The daemon keeps a second socket open for the files in volumes (`src/volumes/files-socket.ts`), so a big file never delays a deploy or a heartbeat. Folium sends it one request per action and waits for the answer. It never stores the files. The daemon opens them inside the volume's folder only, so a link an app made can't reach the rest of the server (`apps/daemon/src/volumes.rs`). A server without that socket is online but has an older daemon.

## Plans

Autumn knows who pays for what, and Stripe takes the payment. Folium keeps a copy of each organization's plan in `organization_plans`, so nothing waits on Autumn when a server connects. Folium reads the plan from Autumn again when someone comes back from paying, and when the webhook says it changed, so events can arrive late, twice or out of order.

A plan only decides if a server can connect or be restored. It never stops one that is already there. Deleting an organization also deletes its Stripe customer, so a checkout left open can’t charge anyone.

`autumn.config.ts` describes the plans of `packages/api/src/plan.ts` for Autumn's own CLI, [atmn](https://docs.useautumn.com/cli/getting-started). `bun run plans:push` shows what would change in the sandbox, using `AUTUMN_SECRET_KEY`. Add `-p` for production, which uses `AUTUMN_PROD_SECRET_KEY`, and `--yes` to apply it.

- `plans:push` only creates what is missing. A plan or feature that already has the same ID shows as skipped: check that it's ours before going on
- To change a plan that exists, run `bunx atmn push` in `apps/server`, read the preview, then add `--yes`
- No push deletes what the config doesn't list, because the account can have other products. That is what `skip_deletions` and `skip_version_deletions` are for: without them, atmn deletes it all
- Don't add `webhooks` to the config: atmn would delete the account's other webhooks. Make ours in Autumn's dashboard

## Run Folium on Folium

The `Dockerfile` at the root of the repo builds one image with the API, the dashboard and the daemon, on port 3000. It runs on any machine with Docker, and Folium can deploy it like any other repo:

1. Start the image by hand on the server with `API_URL=http://localhost:3000`, and add that server from the dashboard
2. Deploy the Folium repo and give it a domain. Paste the same variables without `API_URL`, and with `PUBLIC_URL` set to that domain
3. Set `FOLIUM_URL` in `/etc/folium/env` to that domain, restart `foliumd`, and stop the copy you started

From then on, Redeploy updates Folium. The old version serves until the new one passes its health check, and it only listens after its migrations. Both use the same database for a moment, so a migration can't remove what the old version still reads.

Builds, imports and domains that were running continue on the new version. Without a bucket, built images live in `IMAGES_PATH` until a server has them. An update loses the ones on the old copy's disk, so Folium builds the same commit again when a server asks for one.

Keep Folium's own Postgres outside of Folium, and connect to it directly, not through a transaction pooler: live queries use `LISTEN`. If Folium ever breaks itself, step 1 brings it back.
