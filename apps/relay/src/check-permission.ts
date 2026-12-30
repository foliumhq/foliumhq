import { isPermitted } from "@foliumhq/api/relay-permission";
import { type Redacted, Schema } from "effect";

export const NewProxy = Schema.Struct({
	content: Schema.Struct({
		user: Schema.Struct({ user: Schema.String }),
		proxy_type: Schema.Literal("https"),
		custom_domains: Schema.Tuple([Schema.String]),
		subdomain: Schema.optional(Schema.Literal("")),
		metas: Schema.Struct({ permission: Schema.String }),
	}),
});

export const checkPermission = (
	secret: Redacted.Redacted,
	{ content }: typeof NewProxy.Type,
) => {
	const { user, custom_domains, metas } = content;
	const [name] = custom_domains;
	return isPermitted(secret, { serverId: user.user, name }, metas.permission);
};
