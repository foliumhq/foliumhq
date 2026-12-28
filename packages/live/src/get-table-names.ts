export type Plan = {
	readonly "Relation Name"?: string;
	readonly Plans?: ReadonlyArray<Plan>;
};

export const getTableNames = ({
	"Relation Name": name,
	Plans: plans = [],
}: Plan): ReadonlyArray<string> => {
	const names = plans.flatMap(getTableNames);
	return name === undefined ? names : [name, ...names];
};
