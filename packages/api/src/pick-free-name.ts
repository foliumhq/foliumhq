export function pickFreeName(name: string, taken: ReadonlyArray<string>) {
	const suffixed = taken.map((_, index) => `${name}-${index + 2}`);
	return [name, ...suffixed].find((free) => !taken.includes(free)) ?? name;
}
