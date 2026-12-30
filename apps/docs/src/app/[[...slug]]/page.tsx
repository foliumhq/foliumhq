import { Step, Steps } from "fumadocs-ui/components/steps";
import { Tab, Tabs } from "fumadocs-ui/components/tabs";
import {
	DocsBody,
	DocsDescription,
	DocsPage,
	DocsTitle,
	MarkdownCopyButton,
	ViewOptionsPopover,
} from "fumadocs-ui/layouts/docs/page";
import defaultMdxComponents, { createRelativeLink } from "fumadocs-ui/mdx";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { source } from "@/lib/source";

export const dynamicParams = false;

export function generateStaticParams() {
	return source.generateParams();
}

export async function generateMetadata({
	params,
}: PageProps<"/[[...slug]]">): Promise<Metadata> {
	const { slug } = await params;
	const page = source.getPage(slug);
	if (!page) notFound();

	const { title, description } = page.data;
	return { title, description, alternates: { canonical: page.url } };
}

export default async function Page({ params }: PageProps<"/[[...slug]]">) {
	const { slug } = await params;
	const page = source.getPage(slug);
	if (!page) notFound();

	const { title, description, full } = page.data;
	const { body: Content, toc } = await page.data.load();
	const markdownUrl = `/llms.mdx${page.url === "/" ? "/index" : page.url}.md`;

	return (
		<DocsPage toc={toc} full={full} breadcrumb={{ includeSeparator: true }}>
			<DocsTitle>{title}</DocsTitle>
			<DocsDescription className="mb-0">{description}</DocsDescription>
			<div className="flex items-center gap-2 border-b pb-6">
				<MarkdownCopyButton markdownUrl={markdownUrl} />
				<ViewOptionsPopover
					markdownUrl={markdownUrl}
					githubUrl={`https://github.com/foliumhq/foliumhq/blob/main/apps/docs/content/${page.path}`}
				/>
			</div>
			<DocsBody>
				<Content
					components={{
						...defaultMdxComponents,
						Step,
						Steps,
						Tab,
						Tabs,
						a: createRelativeLink(source, page),
					}}
				/>
			</DocsBody>
		</DocsPage>
	);
}
