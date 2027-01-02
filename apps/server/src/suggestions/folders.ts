export const isInside = (path: string, folder: string) =>
	folder === "" || path.startsWith(`${folder}/`);

export const isAbove = (path: string, folder: string) =>
	isInside(`${folder}/`, path.replace(/\/?[^/]*$/, ""));
