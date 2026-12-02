// Name and thumbnail of a Figma frame, when FIGMA_ACCESS_TOKEN is set (server/core/figma.ts).
import { createFigma } from '../../core/figma.ts';

let figma: ReturnType<typeof createFigma> | undefined;

export default defineEventHandler(async (event) => {
  await requireTeam(event);
  figma ??= createFigma({ token: process.env.FIGMA_ACCESS_TOKEN });
  const { fileKey, nodeId } = getQuery(event);
  if (!fileKey) return { available: false };
  return figma.preview(String(fileKey), String(nodeId ?? ''));
});
