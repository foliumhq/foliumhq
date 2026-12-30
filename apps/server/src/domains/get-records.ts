import type { Domain } from "@foliumhq/api/domain";

export const getProofName = (name: string) => `_folium.${name}`;

export const getRecords = ({
	name,
	isFolium,
	isDirect,
	target,
	organizationId,
}: {
	readonly name: string;
	readonly isFolium: boolean;
	readonly isDirect: boolean;
	readonly target: string | null;
	readonly organizationId: string;
}): Domain["records"] => {
	if (isFolium || target === null) return [];
	const address = { type: "A" as const, name, value: target };
	const proof = {
		type: "TXT" as const,
		name: getProofName(name),
		value: organizationId,
	};
	return isDirect ? [address] : [address, proof];
};
