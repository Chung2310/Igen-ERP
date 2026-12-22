export function isAssistantVisualTool(kind: string) {
  return kind === "chart" || kind === "slide" || kind === "mindmap";
}
