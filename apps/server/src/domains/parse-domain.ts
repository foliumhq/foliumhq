export const parseDomain = (input: string) => {
	const address = input.trim().replace(/^https?:\/\//i, "");
	const url = URL.parse(`https://${address}`);
	const hostname = url?.hostname.replace(/\.$/, "") ?? "";
	const isDomain =
		/^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/.test(
			hostname,
		);
	return isDomain && hostname.length <= 253 ? hostname : undefined;
};
