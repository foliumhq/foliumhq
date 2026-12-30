import type { Domain } from "@foliumhq/api/domain";

export const getProofName = (name: string) => `_folium.${name}`;

export const getRecords = ({
	id,
	name,
	isFolium,
	target,
	isContested,
}: {
	readonly id: string;
	readonly name: string;
	readonly isFolium: boolean;
	readonly target: string | null;
	readonly isContested: boolean;
}): Domain["records"] => {
	if (isFolium || target === null) return [];
	const address = { type: "A" as const, name, value: target };
	const proof = { type: "TXT" as const, name: getProofName(name), value: id };
	return isContested ? [address, proof] : [address];
};
