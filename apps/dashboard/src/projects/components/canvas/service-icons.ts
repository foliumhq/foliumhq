import type { ServiceKind } from "@foliumhq/api/project";
import type { IconNode } from "@foliumhq/ui/components/icon";
import { Archive, Box, Database, Globe, Terminal } from "lucide";

export const serviceIcons: Record<ServiceKind, IconNode> = {
	site: Globe,
	api: Box,
	worker: Terminal,
	database: Database,
	job: Archive,
};
