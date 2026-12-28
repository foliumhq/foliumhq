import { DomainsRpc } from "@foliumhq/api/domain";
import { Unavailable } from "@foliumhq/api/unavailable";
import * as LiveHandlers from "@foliumhq/live/live-handlers";

const unavailable = () =>
	new Unavailable({ message: "Domains aren’t ready yet" });

export const DomainsLive = LiveHandlers.toLayer(DomainsRpc)({
	AddDomain: unavailable,
	ConnectDnsHost: unavailable,
	RemoveDomain: unavailable,
});
