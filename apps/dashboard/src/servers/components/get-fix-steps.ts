import type { Cloud, LinkProblem } from "@foliumhq/api/server";
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";

export const cloudNames: Record<Cloud, string> = {
	aws: "AWS",
	google: "Google Cloud",
	azure: "Azure",
	other: "",
};

type Fix = {
	readonly fix: LinkProblem["fix"];
	readonly cloud: Cloud;
	readonly server: string;
	readonly isNew: boolean;
};

type Step<M> = View.Children<M, never>;
type Steps<M> = ReadonlyArray<Step<M>>;

const getPortSteps = <M>(
	h: Html.H<M>,
	server: string,
): Record<Cloud, Steps<M>> => ({
	aws: [
		["In AWS, open ", h.b(server), " and go to ", h.b("Security")],
		["Open its security group and click ", h.b("Edit inbound rules")],
		[
			"Add ",
			h.b("Custom UDP"),
			", port ",
			h.code("51840"),
			", from ",
			h.code("0.0.0.0/0"),
		],
	],
	google: [
		[
			"In Google Cloud, open ",
			h.b("Firewall policies"),
			" and click ",
			h.b("Create firewall rule"),
		],
		[
			"Pick the network of ",
			h.b(server),
			" and ",
			h.b("All instances in the network"),
		],
		[
			"Allow ",
			h.b("UDP"),
			", port ",
			h.code("51840"),
			", from ",
			h.code("0.0.0.0/0"),
		],
	],
	azure: [
		["In Azure, open ", h.b(server), " and go to ", h.b("Network settings")],
		["Click ", h.b("Create port rule"), " and then ", h.b("Inbound port rule")],
		["Allow ", h.b("UDP"), " to destination port ", h.code("51840")],
	],
	other: [
		[
			"In the firewall of ",
			h.b(server),
			", allow incoming ",
			h.b("UDP"),
			" on port ",
			h.code("51840"),
		],
		[
			"If it’s behind a router, forward ",
			h.b("UDP"),
			" port ",
			h.code("51840"),
			" to it",
		],
	],
});

const getAddressStep = <M>(
	h: Html.H<M>,
	server: string,
): Record<Cloud, Step<M>> => ({
	aws: [
		"In AWS, create ",
		h.b(server),
		" again in a ",
		h.b("public subnet"),
		" with a ",
		h.b("public IP"),
		", so your other servers can reach it",
	],
	google: [
		"In Google Cloud, edit ",
		h.b(server),
		" and set ",
		h.b("External IPv4 address"),
		" to ",
		h.b("Ephemeral"),
	],
	azure: [
		"In Azure, give ",
		h.b(server),
		" a ",
		h.b("public IP"),
		" in a subnet without a NAT gateway",
	],
	other: [
		"Give ",
		h.b(server),
		" a ",
		h.b("public IP"),
		", so your other servers can reach it",
	],
});

export const getFixSteps = <M>(
	h: Html.H<M>,
	{ fix, cloud, server, isNew }: Fix,
): Steps<M> => {
	const steps: Record<Fix["fix"], Steps<M>> = {
		"open-port": getPortSteps(h, server)[cloud],
		"allow-udp": [
			[
				"In the firewall of the network ",
				h.b(server),
				" is on, allow outgoing ",
				h.b("UDP"),
				" to any address and port",
			],
		],
		"allow-udp-on-both": [
			[
				"In the firewall of both networks, allow outgoing ",
				h.b("UDP"),
				" to any address and port",
			],
		],
		"add-public-ip": [
			getAddressStep(h, server)[cloud],
			...(isNew ? [] : getPortSteps(h, server)[cloud]),
		],
	};
	return steps[fix];
};
