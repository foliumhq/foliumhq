# Code rules

- **No comments, in any file.** Use a name, a type or a test; reasons go in the commit message. `bun run lint` fails on any comment, and CI runs it.
- **No new Markdown files.** No plans, summaries, notes or reports. `bun run lint` passes only the exact paths in `allowedMarkdown` in `scripts/check-bans.ts`, READMEs included. Add a path only when Thalles asks for that file.
- **Few tests.** Keep a test only if it catches a realistic bug that types, lint and existing tests miss, and that bug would need an urgent fix or touches security or data loss. Adding none is fine. Do not test copy, styling or that a mock was called, and do not test the same case at two layers.
