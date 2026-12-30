import type { Browser } from "@e2e-dev/web";

export function getCutOff(browser: Browser) {
	return browser.evaluate(() =>
		[...document.querySelectorAll("*")]
			.filter((element) => {
				const { overflowX, overflowY, textOverflow } =
					getComputedStyle(element);
				const { clientWidth, clientHeight, scrollWidth, scrollHeight } =
					element;
				const isCutOffSideways =
					["hidden", "clip"].includes(overflowX) &&
					textOverflow !== "ellipsis" &&
					scrollWidth > clientWidth + 1;
				const isCutOffBelow =
					["hidden", "clip"].includes(overflowY) &&
					scrollHeight > clientHeight + 1;
				return (
					element.checkVisibility({ visibilityProperty: true }) &&
					(isCutOffSideways || isCutOffBelow)
				);
			})
			.map(
				(element) =>
					`${element.tagName.toLowerCase()}.${element.getAttribute("class")} shows ${element.clientWidth}x${element.clientHeight} of ${element.scrollWidth}x${element.scrollHeight}`,
			),
	);
}
