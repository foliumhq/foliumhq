import { Service } from "@foliumhq/api/project";
import { MAX_LISTED_FILES, VolumeFile } from "@foliumhq/api/volume";
import { Button } from "@foliumhq/ui/components/button";
import { Icon } from "@foliumhq/ui/components/icon";
import { Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiSchema } from "effect/ui";
import { Html, HtmlFiles } from "effect/ui/html";
import {
	ChevronDown,
	ChevronRight,
	File as FileIcon,
	Folder,
	Maximize2,
	Minimize2,
	Plus,
	Upload,
} from "lucide";
import { UploadFiles } from "../commands/upload-files";
import { getCauseFailure } from "../get-failure";
import { GetFiles } from "../queries/get-files";
import { FilePane } from "./file-pane";
import { formatSize, getFileRows, getParents } from "./get-file-rows";
import { VolumeForm } from "./volume-form";

const VolumesMessage = UiSchema.TaggedEnum({
	ClickedVolume: {},
	ClickedFile: { file: VolumeFile },
	ClickedNew: {},
	ClickedUpload: {},
	PickedFiles: { files: Schema.Array(Schema.instanceOf(File)) },
	FailedUpload: { reason: Schema.String },
	ClickedExpand: {},
	SavedFile: { path: Schema.String },
	RequestedClosePane: {},
});

const VolumesEvents = UiSchema.TaggedEnum({ RequestedExpand: {} });

const VolumesNoDeps = Html.component({
	name: "Volumes",
	props: Schema.Struct({ service: Service, isExpanded: Schema.Boolean }),
	model: Schema.Struct({
		pane: Schema.Literals(["list", "volume", "file", "new"]),
		file: Schema.NullOr(VolumeFile),
		folder: Schema.String,
		folders: Schema.Array(Schema.String),
		error: Schema.NullOr(Schema.String),
	}),
	message: VolumesMessage,
	events: VolumesEvents,
	queries: {
		files: {
			query: GetFiles,
			args: ({ props: { service }, model }) =>
				service.volume === null
					? undefined
					: { serviceId: service.id, folders: ["", ...model.folders] },
		},
	},
}).make({
	init: ({
		props: {
			service: { volume },
		},
	}) => ({
		pane: volume?.isFile ? "file" : "list",
		file: volume?.isFile
			? {
					path: volume.path.slice(volume.path.lastIndexOf("/") + 1),
					isFolder: false,
					size: 0,
				}
			: null,
		folder: "",
		folders: [],
		error: null,
	}),
	update: {
		ClickedVolume: ($) =>
			$.evolve({
				pane: (pane) => (pane === "volume" ? "list" : "volume"),
				file: null,
				folder: "",
				error: null,
			}),
		ClickedFile: ($, { file }) => {
			const { path, isFolder } = file;
			const parent = getParents(path).at(-1) ?? "";
			if (!isFolder) {
				return $.evolve({ pane: "file", file, folder: parent, error: null });
			}
			const { folders } = $.model;
			return folders.includes(path)
				? $.evolve({
						folder: parent,
						folders: folders.filter(
							(other) => other !== path && !other.startsWith(`${path}/`),
						),
					})
				: $.evolve({ folder: path, folders: [...folders, path] });
		},
		ClickedNew: ($) => $.evolve({ pane: "new", file: null, error: null }),
		ClickedUpload: ($) =>
			$.evolve({ error: null }).run(
				HtmlFiles.pick(({ files }) => VolumesMessage.PickedFiles({ files }), {
					multiple: true,
				}),
			),
		PickedFiles: ($, { files }) =>
			files.length === 0
				? $.model
				: $.run(
						UploadFiles.make({
							serviceId: $.props.service.id,
							folder: $.model.folder,
							files,
						}).pipe(
							Command.match({
								onSuccess: () => Component.noop,
								onFailure: (reason) => VolumesMessage.FailedUpload({ reason }),
							}),
						),
					),
		FailedUpload: ($, { reason }) => $.evolve({ error: reason }),
		ClickedExpand: ($) => $.emit(VolumesEvents.RequestedExpand()),
		SavedFile: ($, { path }) =>
			$.evolve({
				pane: "file",
				file: { path, isFolder: false, size: 0 },
				folder: getParents(path).at(-1) ?? "",
				folders: (folders) => [...new Set([...folders, ...getParents(path)])],
			}),
		RequestedClosePane: ($) => $.evolve({ pane: "list", file: null }),
	},
	view: (h, { pane, file, folder, folders, error }) => {
		const { service, isExpanded } = h.props;
		const { volume } = service;
		const form = VolumeForm(h, { key: "volume", props: { service } });
		if (volume === null) return form;

		const { files } = h.queries;
		const rows = AsyncResult.isSuccess(files)
			? getFileRows(files.value, folders)
			: [];
		const failure = AsyncResult.isFailure(files)
			? getCauseFailure(files.cause)
			: null;
		const problem = error ?? failure;
		const tools = [
			{
				label: "New file",
				icon: Plus,
				onPress: VolumesMessage.ClickedNew(),
				isShown: !volume.isFile,
			},
			{
				label: "Upload",
				icon: Upload,
				onPress: VolumesMessage.ClickedUpload(),
				isShown: !volume.isFile,
			},
			{
				label: isExpanded ? "Exit full screen" : "Full screen",
				icon: isExpanded ? Minimize2 : Maximize2,
				onPress: VolumesMessage.ClickedExpand(),
				isShown: true,
			},
		].filter(({ isShown }) => isShown);

		return h.div
			.class("drawer-split volume-files")
			.attr("data-pane", pane)
			.children(
				h.div.class("files").children(
					h.div.class("files-bar").children(
						h.button
							.attrs({
								type: "button",
								"aria-expanded": `${pane === "volume"}`,
							})
							.on("click", VolumesMessage.ClickedVolume())
							.children(
								folder === "" ? volume.path : `${volume.path}/${folder}`,
							),
						tools.map(({ label, icon, onPress }) =>
							Button(h, { variant: "ghost", size: "icon", onPress })
								.key(label)
								.attrs({ "aria-label": label, title: label })
								.children(Icon(h, { icon })),
						),
					),
					problem !== null &&
						h.p.class("form-error").attr("role", "alert").children(problem),
					h.div
						.class("drawer-items")
						.attrs({ role: "group", "aria-label": "Files" })
						.children(
							rows.map((row) => {
								const isOpen = folders.includes(row.file.path);
								return h.button
									.key(row.file.path)
									.attrs({
										type: "button",
										"aria-current":
											row.file.path === file?.path ? "true" : undefined,
										"aria-expanded": row.file.isFolder
											? `${isOpen}`
											: undefined,
									})
									.style({ paddingLeft: `${12 + row.depth * 24}px` })
									.on("click", VolumesMessage.ClickedFile({ file: row.file }))
									.children(
										row.file.isFolder &&
											Icon(h, { icon: isOpen ? ChevronDown : ChevronRight }),
										Icon(h, { icon: row.file.isFolder ? Folder : FileIcon }),
										h.span(row.name),
										!row.file.isFolder && h.time(formatSize(row.file.size)),
									);
							}),
							AsyncResult.isSuccess(files) &&
								rows.length === 0 &&
								h.p.class("file-empty").children("No files yet"),
							rows.length >= MAX_LISTED_FILES &&
								h.p
									.class("file-empty")
									.children("Each folder shows its first 1,000 files"),
						),
				),
				pane === "file" || pane === "new"
					? FilePane(h, {
							key: file?.path ?? "new",
							props: {
								serviceId: service.id,
								folder,
								file,
								isOnlyFile: volume.isFile,
								isExpanded,
							},
							onEmit: {
								Saved: ({ path }) => VolumesMessage.SavedFile({ path }),
								RequestedClose: () => VolumesMessage.RequestedClosePane(),
							},
						})
					: form,
			);
	},
});

export const Volumes = VolumesNoDeps.pipe(
	Component.provide([GetFiles.layer, UploadFiles.layer]),
);
