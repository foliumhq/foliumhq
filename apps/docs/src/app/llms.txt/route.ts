import { docsLlms } from "@/lib/source";

export const revalidate = false;

const PREAMBLE = [
	"# Folium docs",
	"",
	"> Deploy GitHub repositories, Postgres, Redis, and Docker images to Linux servers you already own.",
	"",
	"## Instructions for agents",
	"",
	"- Install the CLI: `curl -fsSL https://foliumhq.com/cli.sh | sh` (or `npm install -g @foliumhq/cli`).",
	"- Install the coding agent skill: `folium agent install`.",
	"- When stdout is not a terminal (or with `--json`), every CLI command prints single-line JSON and never prompts for confirmation.",
	"- Run `folium --help` or `folium <command> --help` for exact flags, and `folium api <call> --schema` for canvas RPC calls.",
	"- Every page below is Markdown at `/llms.mdx/<slug>.md`. Read all docs in one file at `/llms-full.txt`.",
	"",
	"## Documentation",
].join("\n");

export async function GET() {
	const response = await docsLlms.serve("/llms.txt");
	if (!response) return new Response(null, { status: 404 });
	const body = (await response.text()).replace(/^# [^\n]+\n*/, "");
	return new Response(`${PREAMBLE}\n\n${body}`, {
		headers: { "content-type": "text/plain; charset=utf-8" },
	});
}
