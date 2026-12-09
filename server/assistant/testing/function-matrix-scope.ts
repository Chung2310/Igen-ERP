/** Keep both offline matrices aligned while sampling choice flows outside the core scope. */
export const functionMatrixModules = (process.env.ASSISTANT_MATRIX_MODULES ||
  'hr,quotation,student,worker,labor-partner,retail-partner,student-partner,healthcare,inventory,repair,retail,finance')
  .split(',').map(value => value.trim()).filter(Boolean);

/** Representative operations from modules with reference or enum choices. */
export const functionMatrixChoiceOperationIds = new Set([
  'architect.project.update',
  'chat.room.transfer-admin',
  'company-knowledge.documents.scopes.update',
  'customer.update',
  'legal.review.decision',
  'marketing.holiday-campaign.enabled.update',
  'omni-inbox.leads.link-student',
  'resource.google-drive.move',
  'marketing.content.draft.create',
]);

export function isFunctionMatrixOperation(operation: { id: string; module: string }) {
  return functionMatrixModules.includes(operation.module) || functionMatrixChoiceOperationIds.has(operation.id);
}
