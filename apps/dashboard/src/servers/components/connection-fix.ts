import {
	CONNECTION_HELP_URL,
	Cloud,
	LinkProblem,
	type ServerLink,
} from "@foliumhq/api/server";
import { ButtonLink } from "@foliumhq/ui/components/button-link";
import { Icon } from "@foliumhq/ui/components/icon";
import { StatusDot } from "@foliumhq/ui/components/status-dot";
import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import type { Html } from "effect/ui/html";
import { ArrowUpRight, Check, Server, X } from "lucide";
import { getFixSteps } from "./get-fix-steps";
import { InstallCommand } from "./install-command";

const Fix = {
	server: Schema.String,
	cloud: Cloud,
	fix: LinkProblem.fields.fix,
};

export const ServerFix = UiSchema.TaggedEnum({
	Refused: { ...Fix, refusedId: Schema.String },
	Pair: { ...Fix, peer: Schema.String, serverIds: Schema.Array(Schema.String) },
});
export type ServerFix = typeof ServerFix.Type;

type ConnectionFixProps = {
	readonly organizationId: string;
	readonly problem: ServerFix;
	readonly links: ReadonlyArray<ServerLink>;
};

export function ConnectionFix<M>(
	h: Html.H<M>,
	{ organizationId, problem, links }: ConnectionFixProps,
) {
	const isNew = problem._tag === "Refused";
	const isConnected =
		problem._tag === "Pair" &&
		links.some(
			({ serverIds, status }) =>
				status === "connected" &&
				problem.serverIds.every((id) => serverIds.includes(id)),
		);
	const waiting = isNew
		? "Waiting for it to connect"
		: "Waiting for them to connect";

	return h.div.class("connection-fix").children(
		problem._tag === "Pair" &&
			h.div
				.class("connection-pair")
				.attr("data-connected", `${isConnected}`)
				.children(
					Icon(h, { icon: Server }),
					h.span(problem.server),
					h.i.children(Icon(h, { icon: isConnected ? Check : X })),
					Icon(h, { icon: Server }),
					h.span(problem.peer),
				),
		h.ol.children(
			getFixSteps(h, { ...problem, isNew }).map((step) =>
				h.li(h.p.children(step)),
			),
			problem._tag === "Refused" &&
				h.li(
					h.p("Run this on it again"),
					InstallCommand(h, {
						key: "command",
						props: { organizationId, refusedId: problem.refusedId },
					}),
				),
		),
		h.p
			.class("dialog-status")
			.attr("role", "status")
			.children(
				StatusDot(h, { status: isConnected ? "online" : "pending" }),
				h.span(isConnected ? "Connected" : waiting),
				ButtonLink(h, {
					href: CONNECTION_HELP_URL,
					variant: "outline",
					size: "sm",
				})
					.attrs({ target: "_blank", rel: "noreferrer" })
					.children("Learn more", Icon(h, { icon: ArrowUpRight })),
			),
	);
}
