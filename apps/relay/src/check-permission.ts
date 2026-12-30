import { Port } from "@foliumhq/api/public-port";
import { getPortName, isPermitted } from "@foliumhq/api/relay-permission";
import { type Redacted, Schema } from "effect";

const Allowed = Schema.Struct({ permission: Schema.String });
const User = Schema.Struct({ user: Schema.String });

const Domain = Schema.Struct({
	user: User,
	proxy_type: Schema.Literal("https"),
	custom_domains: Schema.Tuple([Schema.String]),
	subdomain: Schema.optional(Schema.Literal("")),
	metas: Allowed,
});

const PublicPort = Schema.Struct({
	user: User,
	proxy_type: Schema.Literals(["tcp", "udp"]),
	remote_port: Port,
	metas: Allowed,
});

export const NewProxy = Schema.Struct({
	content: Schema.Union([Domain, PublicPort]),
});

const getName = (content: (typeof NewProxy.Type)["content"]) =>
	content.proxy_type === "https"
		? content.custom_domains[0]
		: getPortName(content.proxy_type, content.remote_port);

export const checkPermission = (
	secret: Redacted.Redacted,
	{ content }: typeof NewProxy.Type,
) =>
	isPermitted(
		secret,
		{ serverId: content.user.user, name: getName(content) },
		content.metas.permission,
	);
