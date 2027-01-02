import type { VolumeFile } from "@foliumhq/api/volume";

const config = `server:
  listen: 0.0.0.0:8080
  secret: 9f2c61e0b7d84a53

smtp:
  host: smtp.example.com
  port: 587
  username: 7be0a1c4
  password: demo-password

queue:
  url: redis://redis:6379
  workers: 4 # one per core
`;

const welcome = `<h1>Welcome to Acme</h1>
<p>Your order is <a href="https://shop.example.com">on its way</a>.</p>
`;

const encode = (text: string) => new TextEncoder().encode(text);

export const demoFiles: ReadonlyMap<
	string,
	ReadonlyMap<string, Uint8Array>
> = new Map([
	[
		"storefront-worker",
		new Map([
			["config.yml", encode(config)],
			["templates/receipt.html", encode(welcome)],
			["templates/welcome.html", encode(welcome)],
			["queue.db", new Uint8Array(48_000)],
			["worker.log", encode("Worker started\nSent 12 emails\n")],
		]),
	],
]);

export function listDemoFiles(
	files: ReadonlyMap<string, Uint8Array>,
	folders: ReadonlyArray<string>,
): ReadonlyArray<VolumeFile> {
	return folders.flatMap((folder) => {
		const prefix = folder === "" ? "" : `${folder}/`;
		const inside = [...files].filter(([path]) => path.startsWith(prefix));
		const names = inside.map(
			([path]) => path.slice(prefix.length).split("/")[0] ?? "",
		);
		return [...new Set(names)]
			.map((name) => {
				const path = `${prefix}${name}`;
				const content = files.get(path);
				return {
					path,
					isFolder: content === undefined,
					size: content?.length ?? 0,
				};
			})
			.toSorted(
				(a, b) =>
					Number(b.isFolder) - Number(a.isFolder) ||
					a.path.localeCompare(b.path),
			);
	});
}
