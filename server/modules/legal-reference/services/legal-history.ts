// Rejected submissions may also be marked superseded. Follow publication links only.
type Revision = {
  _id: unknown;
  documentId: unknown;
  companyCode: string;
  extractionStatus: string;
  lifecycleStatus: string;
  supersedesVersionId?: unknown;
  effectiveFrom?: Date;
  effectiveTo?: Date;
};

export function publishedChain<T extends Revision>(
  document: { _id: unknown; companyCode: string; currentVersionId?: unknown },
  byId: Map<string, T>,
): T[] {
  const result: T[] = [];
  const seen = new Set<string>();
  let key = String(document.currentVersionId);
  while (document.currentVersionId && !seen.has(key)) {
    const version = byId.get(key);
    if (!version || version.extractionStatus !== "indexed" ||
        version.companyCode !== document.companyCode || String(version.documentId) !== String(document._id)) break;
    if (!result.length) {
      if (version.lifecycleStatus !== "current") break;
    } else {
      const next = result[result.length - 1];
      if (version.lifecycleStatus !== "superseded" || !version.effectiveTo || !next.effectiveFrom ||
          !(version.effectiveTo < next.effectiveFrom) ||
          (version.effectiveFrom && version.effectiveFrom > version.effectiveTo)) break;
    }
    result.push(version);
    seen.add(key);
    if (!version.supersedesVersionId) break;
    key = String(version.supersedesVersionId);
  }
  return result;
}
