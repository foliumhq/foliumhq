import { Option } from "effect";

const REPO =
	/^(?:git@github\.com:|(?:https?:\/\/|ssh:\/\/git@)?(?:www\.|ssh\.)?github\.com(?::\d+)?\/)?([a-z\d-]+\/[\w.-]*[\w-][\w.-]*)(?:\/.*)?$/i;
const TREE = /\/tree\/([^?#]+?)\/?(?:[?#].*)?$/;

const decode = Option.liftThrowable(decodeURIComponent);

export const parseRepo = (input: string) => {
	const address = input.trim();
	const repo = REPO.exec(address)?.[1]?.replace(/\.git$/, "");
	if (repo === undefined) return undefined;
	const tree = TREE.exec(address)?.[1] ?? null;
	return {
		repo,
		tree: tree && Option.getOrElse(decode(tree), () => tree),
	};
};
