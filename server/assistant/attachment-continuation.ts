export function pendingActionIdForImageContinuation(input: {
  mode: "work" | "qa";
  hasVisualAttachments: boolean;
  pendingActionId?: string;
  pendingStatus?: string;
  pendingActionMethod?: string;
  pendingActionReadOnly?: boolean;
  interpretedActionId?: string | null;
  interpretedNewRequest?: boolean;
  interpretedCancelled?: boolean;
}): string | undefined {
  if (input.mode !== "work" || !input.hasVisualAttachments || !input.pendingActionId
    || input.pendingStatus !== "collecting"
    || !["POST", "PATCH", "PUT"].includes(input.pendingActionMethod || "")
    || input.pendingActionReadOnly
    || input.interpretedActionId
    || input.interpretedNewRequest
    || input.interpretedCancelled) return undefined;

  return input.pendingActionId;
}
