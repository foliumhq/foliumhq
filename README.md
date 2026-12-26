# foliumhq

Bun + Turborepo, scaffolded with [Better T Stack](https://better-t-stack.dev). The backend is [Effect](https://effect.website).

- `apps/server`: the HTTP API, on port 3000 (`PORT` changes it)
- `packages/config`: the shared TypeScript config

```bash
bun install
bun run dev
bun run test
bun run check-types
bun run check        # Biome, fixes what it can
```
