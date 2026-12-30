import type { LogLine } from "@foliumhq/api/deployment";
import { DateTime } from "effect";
import type { Html } from "effect/ui/html";
import { highlightLog } from "./highlight-log";

export type LogProps = {
	lines: ReadonlyArray<LogLine>;
	error?: { at: DateTime.Utc; text: string } | null;
};

const formatTime = (at: DateTime.Utc) =>
	DateTime.formatLocal(at, {
		hour: "2-digit",
		minute: "2-digit",
		second: "2-digit",
		hourCycle: "h23",
	});

export function Log<M>(h: Html.H<M>, { lines, error = null }: LogProps) {
	if (lines.length === 0 && error === null) {
		return h.p.class("log-empty").children("No logs yet");
	}
	return h.ol
		.class("log")
		.attr("aria-label", "Log")
		.children(
			error !== null &&
				h.li
					.key("error")
					.class("log-error")
					.children(h.time(formatTime(error.at)), h.p(error.text)),
			lines
				.toReversed()
				.map(({ line, at, text }) =>
					h.li
						.key(`${line}`)
						.children(
							h.time(formatTime(at)),
							h.p(
								highlightLog(text).map((token) =>
									token.color === null
										? token.text
										: h.span.class(`log-${token.color}`).children(token.text),
								),
							),
						),
				),
		);
}
