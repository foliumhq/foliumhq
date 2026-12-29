import type { Server } from "@foliumhq/api/server";
import type { Registration } from "../daemon/protocol";

type Host = {
	readonly name: string;
	readonly provider: Server["provider"];
};

const EC2_HOSTNAME = /^(ip(-\d+){4}|i-[\da-f]{8,17})$/;
const UNNAMED_HOSTNAME = /^(localhost|\d*)$/;

const aws: Host = { name: "aws", provider: "aws" };
const unknown: Host = { name: "server", provider: "own" };

const hosts: ReadonlyMap<string | undefined, Host> = new Map([
	["Amazon EC2", aws],
	["DigitalOcean", { name: "digitalocean", provider: "digitalocean" }],
	["Vultr", { name: "vultr", provider: "vultr" }],
	["Hetzner", { name: "hetzner", provider: "own" }],
	["Google", { name: "google", provider: "own" }],
	["Linode", { name: "linode", provider: "own" }],
	["Akamai", { name: "linode", provider: "own" }],
	["UpCloud", { name: "upcloud", provider: "own" }],
]);

export function describeHost({
	hostname,
	vendor,
}: Pick<Registration, "hostname" | "vendor">) {
	const [label = ""] = hostname.split(".");
	const isEc2 = EC2_HOSTNAME.test(label);
	const host = hosts.get(vendor) ?? (isEc2 ? aws : unknown);
	return {
		label,
		hostName: host.name,
		provider: host.provider,
		isUnnamed: isEc2 || UNNAMED_HOSTNAME.test(label),
	};
}
