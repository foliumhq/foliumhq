# Code rules

- **No comments.** Use a name, a type or a test; reasons go in the commit message. `bun run lint` fails on any comment in TypeScript or JavaScript, and CI runs it. Never add an `oxlint-disable`.
- **No new Markdown files.** No plans, summaries, notes or reports. `.gitignore` ignores every Markdown file except the listed ones, READMEs included. Never force-add one; add a path to the list only when Thalles asks for that file.
- **Few tests.** Keep a test only if it catches a realistic bug that types, lint and existing tests miss, and that bug would need an urgent fix or touches security or data loss. Adding none is fine. Do not test copy, styling or that a mock was called, and do not test the same case at two layers.
