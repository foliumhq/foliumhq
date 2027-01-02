import type { VolumeFile } from "@foliumhq/api/volume";

export type FileRow = { file: VolumeFile; name: string; depth: number };

const getFolder = (path: string) => path.slice(0, path.lastIndexOf("/") + 1);

export function getFileRows(
	files: ReadonlyArray<VolumeFile>,
	folders: ReadonlyArray<string>,
	parent = "",
): ReadonlyArray<FileRow> {
	return files
		.filter(({ path }) => getFolder(path) === parent)
		.flatMap((file) => [
			{
				file,
				name: file.path.slice(parent.length),
				depth: parent.split("/").length - 1,
			},
			...(folders.includes(file.path)
				? getFileRows(files, folders, `${file.path}/`)
				: []),
		]);
}

export function getParents(path: string) {
	const parts = path.split("/").slice(0, -1);
	return parts.map((_, index) => parts.slice(0, index + 1).join("/"));
}

export function formatSize(bytes: number) {
	if (bytes < 1024) return `${bytes} B`;
	const units = ["KB", "MB", "GB", "TB"];
	const power = Math.min(Math.floor(Math.log2(bytes) / 10), units.length);
	const size = bytes / 1024 ** power;
	return `${size < 10 ? size.toFixed(1) : Math.round(size)} ${units[power - 1]}`;
}
