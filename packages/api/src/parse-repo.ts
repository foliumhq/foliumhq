const REPO =
	/^(?:(?:https?:\/\/|ssh:\/\/git@|git@)?(?:www\.)?github\.com[/:])?([a-z\d-]+\/[\w.-]*[\w-][\w.-]*)(?:\/.*)?$/i;
const FOLDER = /\/tree\/[^/]+\/([^?#]+?)\/?(?:[?#].*)?$/;

export const parseRepo = (input: string) => {
	const repo = REPO.exec(input.trim())?.[1]?.replace(/\.git$/, "");
	if (repo === undefined) return undefined;
	return { repo, directory: FOLDER.exec(input.trim())?.[1] ?? null };
};
