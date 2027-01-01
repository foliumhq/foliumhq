import { llms, loader } from "fumadocs-core/source";
import { metaSchema, pageSchema } from "fumadocs-core/source/schema";
import { defineDocs } from "fumadocs-mdx/macro";

const docs = defineDocs({
	dir: "content",
	docs: {
		schema: pageSchema.extend({ metaTitle: pageSchema.shape.title }),
	},
	meta: { schema: metaSchema },
});

export const source = loader(docs.toFumadocsSource(), { baseUrl: "/" });

export const docsLlms = llms(source, {
	renderPage: async ({ url, data }) =>
		`# ${data.title} (${url})\n\n${await data.getText("processed")}`,
	renderUrl: ({ url }) => (/\.(md|txt)$/.test(url) ? `/llms.mdx${url}` : url),
});
