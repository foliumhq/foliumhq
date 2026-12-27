import type { IconNode } from "@foliumhq/ui/components/icon";
import { Archive, Box, Database, Globe, Layers, Terminal } from "lucide";
import type { ServiceKind } from "#domain/projects/project";

export const serviceIcons: Record<ServiceKind, IconNode> = {
	site: Globe,
	api: Box,
	worker: Terminal,
	postgres: Database,
	redis: Layers,
	job: Archive,
};
