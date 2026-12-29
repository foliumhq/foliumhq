# @foliumhq/ui

shadcn's approach on [Effect UI](https://effect.website): local components you edit, styled with Tailwind and `cva`, on top of the accessible parts in `effect/ui/kit`. shadcn's own components need React, so `shadcn add` does not work here. Port the class names and draw them with `h`.

- `src/styles/tokens.css`: the font, and tokens with shadcn's names (`--background`, `--card`, `--primary`…), plus `--panel`, `--surface`, `--success` and `--warning`. `apps/docs` uses them too
- `src/styles/globals.css`: Tailwind and the base styles on top of the tokens
- `src/components`: one file per component
- `src/flow`: the canvas. Drag, zoom, pan and edge paths come from `@xyflow/system`, the engine under React Flow and Svelte Flow; these files only connect it to Effect UI
- `src/lib/cn.ts`: merges Tailwind classes

```ts
import { Button } from "@foliumhq/ui/components/button";

Button(h, {
	variant: "outline",
	size: "sm",
	onPress: Message.ClickedDeploy(),
}).children("Deploy");
```

Nothing here knows about projects, services or servers. An app declares its layers as `theme, base, components, utilities, app`, so its own CSS wins over a component's classes.
