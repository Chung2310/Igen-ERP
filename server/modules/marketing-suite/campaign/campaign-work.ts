// Only new, fully persisted campaign drafts opt in to preparation and its AI costs.
export function campaignWorkFilter(job: string) {
  if (job === "prepare" || job === "media" || job === "verify") {
    return { $or: [{ status: "active" as const }, { status: "preparing" as const }, { status: "draft" as const, prepareInDraft: true }] };
  }
  return { status: "active" as const };
}

// Only the writing stage may run before the approved slide video arrives.
export const canPrepareVideo = {
  $nor: [{ awaitingIgenCut: true, approvedSlideScript: { $in: [null, ""] } }],
};
