import { getBezierPath, Position } from "@xyflow/system";
import type { FlowNode } from "./flow-node";

const SOCKET_GAP = 3;
const DIAGONAL_SHIFT = 22;

export function getEdgePath(from: FlowNode, to: FlowNode) {
	const sourceX = from.x + from.width / 2;
	const sourceY = from.y + from.height / 2;
	const targetX = to.x + to.width / 2;
	const targetY = to.y + to.height / 2;
	const gapX = Math.abs(targetX - sourceX) - (from.width + to.width) / 2;
	const gapY = Math.abs(targetY - sourceY) - (from.height + to.height) / 2;
	const directionX = Math.sign(targetX - sourceX);
	const directionY = Math.sign(targetY - sourceY);
	const isDiagonal = gapX > 0 && gapY > 0;

	if (gapX <= 0 || gapY > gapX) {
		const shift = isDiagonal ? directionX * DIAGONAL_SHIFT : 0;
		const [path] = getBezierPath({
			sourceX: sourceX + shift,
			sourceY: sourceY + directionY * (from.height / 2 + SOCKET_GAP),
			sourcePosition: directionY < 0 ? Position.Top : Position.Bottom,
			targetX: targetX - shift,
			targetY: targetY - directionY * (to.height / 2 + SOCKET_GAP),
			targetPosition: directionY < 0 ? Position.Bottom : Position.Top,
		});
		return path;
	}

	const shift = isDiagonal ? directionY * DIAGONAL_SHIFT : 0;
	const [path] = getBezierPath({
		sourceX: sourceX + directionX * (from.width / 2 + SOCKET_GAP),
		sourceY: sourceY + shift,
		sourcePosition: directionX < 0 ? Position.Left : Position.Right,
		targetX: targetX - directionX * (to.width / 2 + SOCKET_GAP),
		targetY: targetY - shift,
		targetPosition: directionX < 0 ? Position.Right : Position.Left,
	});
	return path;
}
