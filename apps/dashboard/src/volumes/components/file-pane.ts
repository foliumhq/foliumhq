import { VolumeFile } from "@foliumhq/api/volume";
import { Button, buttonVariants } from "@foliumhq/ui/components/button";
import { Icon } from "@foliumhq/ui/components/icon";
import { Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Mount, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { ChevronLeft } from "lucide";
import { ConfirmDialog } from "#components/confirm-dialog";
import { DeleteFile } from "../commands/delete-file";
import { DownloadFile } from "../commands/download-file";
import { SaveFile } from "../commands/save-file";
import { AttachFileEditor } from "../editor/attach-file-editor";
import { getCauseFailure, getFailure } from "../get-failure";
import { GetFile } from "../queries/get-file";

const MAX_TEXT_BYTES = 1024 * 1024;

const FilePaneMessage = UiSchema.TaggedEnum({
	UpdatedName: { name: Schema.String },
	UpdatedText: { text: Schema.String },
	SubmittedFile: {},
	SucceededSaveFile: { path: Schema.String },
	ClickedDownload: { path: Schema.String },
	ClickedDelete: {},
	RequestedCloseDelete: {},
	ConfirmedDelete: { path: Schema.String },
	SucceededDeleteFile: {},
	ClickedBack: {},
	FailedRequest: { reason: Schema.String },
});

const FilePaneEvents = UiSchema.TaggedEnum({
	Saved: { path: Schema.String },
	RequestedClose: {},
});

const FilePaneNoDeps = Html.component({
	name: "FilePane",
	props: Schema.Struct({
		serviceId: Schema.String,
		folder: Schema.String,
		file: Schema.NullOr(VolumeFile),
		canDelete: Schema.Boolean,
		isExpanded: Schema.Boolean,
	}),
	model: Schema.Struct({
		name: Schema.String,
		draft: Schema.NullOr(Schema.String),
		isDeleting: Schema.Boolean,
		error: Schema.NullOr(Schema.String),
	}),
	message: FilePaneMessage,
	events: FilePaneEvents,
	queries: {
		file: {
			query: GetFile,
			args: ({ props: { serviceId, file } }) =>
				file === null || file.size > MAX_TEXT_BYTES
					? undefined
					: { serviceId, path: file.path },
		},
	},
}).make({
	init: ({ props: { folder } }) => ({
		name: folder === "" ? "" : `${folder}/`,
		draft: null,
		isDeleting: false,
		error: null,
	}),
	update: {
		UpdatedName: ($, { name }) => $.evolve({ name, error: null }),
		UpdatedText: ($, { text }) => $.evolve({ draft: text, error: null }),
		SubmittedFile: ($) => {
			const path = $.props.file?.path ?? $.model.name.trim();
			return $.evolve({ error: null }).run(
				SaveFile.make({
					serviceId: $.props.serviceId,
					path,
					content: new TextEncoder().encode($.model.draft ?? ""),
					isRedeploying: true,
				}).pipe(
					Command.match({
						onSuccess: () => FilePaneMessage.SucceededSaveFile({ path }),
						onFailure: (error) =>
							FilePaneMessage.FailedRequest({ reason: getFailure(error) }),
					}),
				),
			);
		},
		SucceededSaveFile: ($, { path }) => $.emit(FilePaneEvents.Saved({ path })),
		ClickedDownload: ($, { path }) =>
			$.evolve({ error: null }).run(
				DownloadFile.make({ serviceId: $.props.serviceId, path }).pipe(
					Command.match({
						onSuccess: () => Component.noop,
						onFailure: (reason) => FilePaneMessage.FailedRequest({ reason }),
					}),
				),
			),
		ClickedDelete: ($) => $.evolve({ isDeleting: true, error: null }),
		RequestedCloseDelete: ($) => $.evolve({ isDeleting: false }),
		ConfirmedDelete: ($, { path }) =>
			$.evolve({ error: null }).run(
				DeleteFile.make({ serviceId: $.props.serviceId, path }).pipe(
					Command.match({
						onSuccess: () => FilePaneMessage.SucceededDeleteFile(),
						onFailure: (error) =>
							FilePaneMessage.FailedRequest({ reason: getFailure(error) }),
					}),
				),
			),
		SucceededDeleteFile: ($) => $.emit(FilePaneEvents.RequestedClose()),
		ClickedBack: ($) => $.emit(FilePaneEvents.RequestedClose()),
		FailedRequest: ($, { reason }) => $.evolve({ error: reason }),
	},
	view: (h, { name, draft, isDeleting, error }) => {
		const { file, canDelete, isExpanded } = h.props;
		const loaded = AsyncResult.isSuccess(h.queries.file)
			? h.queries.file.value.text
			: null;
		const isLoading = file !== null && AsyncResult.isInitial(h.queries.file);
		const isTooBig = file !== null && file.size > MAX_TEXT_BYTES;
		const isUnreadable =
			AsyncResult.isSuccess(h.queries.file) && loaded === null;
		const text = draft ?? loaded ?? (file === null ? "" : null);
		const failure = AsyncResult.isFailure(h.queries.file)
			? getCauseFailure(h.queries.file.cause)
			: null;
		const problem = error ?? failure;

		return h.form
			.class("drawer-pane file-pane")
			.on("submit", FilePaneMessage.SubmittedFile())
			.children(
				h.div.class("file-name").children(
					Button(h, {
						variant: "ghost",
						size: "icon",
						class: "file-back",
						onPress: FilePaneMessage.ClickedBack(),
					})
						.attr("aria-label", "Back to files")
						.children(Icon(h, { icon: ChevronLeft })),
					file === null
						? h.input
								.attrs({
									"aria-label": "File name",
									placeholder: "config.yml",
									autocomplete: "off",
									autocapitalize: "off",
									spellcheck: "false",
									required: "",
								})
								.value(name)
								.on("input", ({ value }) =>
									FilePaneMessage.UpdatedName({ name: value }),
								)
						: h.span(file.path),
				),
				text !== null &&
					h.div.class("file-text").onMount(
						AttachFileEditor({
							label: file?.path ?? "New file",
							path: file?.path ?? name,
							text: loaded ?? "",
							hasLineNumbers: isExpanded,
						}).pipe(Mount.map((text) => FilePaneMessage.UpdatedText({ text }))),
					),
				(isTooBig || isUnreadable) &&
					h.p
						.class("file-empty")
						.children(
							isTooBig ? "Too big to edit here" : "This isn’t a text file",
						),
				h.div.class("drawer-pane-actions").children(
					text !== null &&
						h.button
							.class(buttonVariants({ size: "sm" }))
							.attr("type", "submit")
							.disabled(
								(file !== null && (draft === null || draft === loaded)) ||
									h.isRunning(SaveFile),
							)
							.children("Save and redeploy"),
					file !== null &&
						!isLoading && [
							Button(h, {
								variant: "ghost",
								size: "sm",
								disabled: h.isRunning(DownloadFile),
								onPress: FilePaneMessage.ClickedDownload({ path: file.path }),
							}).children("Download"),
							canDelete &&
								Button(h, {
									variant: "ghost",
									size: "sm",
									onPress: FilePaneMessage.ClickedDelete(),
								}).children("Delete"),
						],
					problem !== null &&
						!isDeleting &&
						h.p.class("form-error").attr("role", "alert").children(problem),
				),
				isDeleting &&
					file !== null &&
					ConfirmDialog(h, {
						key: "delete-file",
						title: `Delete ${file.path}?`,
						action: "Delete",
						error,
						isRunning: h.isRunning(DeleteFile),
						onConfirm: FilePaneMessage.ConfirmedDelete({ path: file.path }),
						onRequestClose: FilePaneMessage.RequestedCloseDelete(),
						children: [
							h.p
								.class("dialog-text")
								.children("You won’t be able to get it back."),
						],
					}),
			);
	},
});

export const FilePane = FilePaneNoDeps.pipe(
	Component.provide([
		GetFile.layer,
		SaveFile.layer,
		DeleteFile.layer,
		DownloadFile.layer,
	]),
);
