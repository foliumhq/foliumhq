# @foliumhq/api

What the dashboard and the server agree on: the schemas and one RPC group, `FoliumRpc`. Nothing here runs on its own, so it is safe to import in the browser.

`authQuery` is live: it sends a new value whenever the data changes. `authMutation` saves and returns. `DeploymentLogs` is a plain stream and `Repos` and `ServerOffers` are plain calls, because they reach outside the database.
