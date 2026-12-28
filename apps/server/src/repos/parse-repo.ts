const REPO =
	/^(?:(?:https?:\/\/)?(?:www\.)?github\.com\/)?([a-z\d-]+\/[\w.-]*[\w-][\w.-]*)(?:\/.*)?$/i;

export const parseRepo = (input: string) =>
	REPO.exec(input.trim())?.[1]?.replace(/\.git$/, "");
