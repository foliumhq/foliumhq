const IMAGE =
	/^(?:docker\s+pull\s+)?(?!(?:www\.)?github\.com\/)((?:[a-z\d][a-z\d.-]*(?::\d+)?\/)?[a-z\d][a-z\d._-]*(?:\/[a-z\d][a-z\d._-]*)*(?::\w[\w.-]*)?(?:@sha256:[a-f\d]{64})?)$/;
const REGISTRY = /^(?:[^/]*[.:][^/]*|localhost)\//;

export const parseImage = (input: string) => IMAGE.exec(input.trim())?.[1];

export const getImagePath = (image: string) => image.replace(REGISTRY, "");

export function getImageName(image: string) {
	const [name = image] = image.split("/").slice(-1).join().split(/[:@]/);
	return name;
}
