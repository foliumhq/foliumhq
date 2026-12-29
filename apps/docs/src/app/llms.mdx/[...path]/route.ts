import { notFound } from "next/navigation";
import { docsLlms } from "@/lib/source";

export const revalidate = false;
export const dynamicParams = false;

export async function generateStaticParams() {
	const files = await docsLlms.files();
	return files
		.filter((file) => file.endsWith(".md"))
		.map((file) => ({ path: decodeURI(file).slice(1).split("/") }));
}

export async function GET(
	_request: Request,
	{ params }: RouteContext<"/llms.mdx/[...path]">,
) {
	const { path } = await params;
	return (await docsLlms.serve(`/${path.join("/")}`)) ?? notFound();
}
