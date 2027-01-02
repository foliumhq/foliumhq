# @foliumhq/api

What the dashboard and the server agree on: the schemas and one RPC group, `FoliumRpc`. Nothing here runs on its own, so it is safe to import in the browser.

`LiveRpc.query` is live: it sends a new value whenever the data changes. `Rpc.make` in the same group is a mutation: it saves and returns. Every group ends in `.middleware(Auth)`, so all its calls need a signed-in user. `DeploymentLogs` is a plain stream, and `Repos`, `ServerOffers`, `ChangePlan`, `OpenBilling` and `DatabasesRpc` are plain calls, because they reach outside the database.
