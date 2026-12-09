import { ASSISTANT_OPERATIONS, defaultWorkflow } from '../catalog';
import type { AssistantDataShape } from '../../../src/shared/assistant-workflow';

/** Keep both offline matrices aligned while sampling choice flows outside the core scope. */
export const functionMatrixModules = (process.env.ASSISTANT_MATRIX_MODULES ||
  'hr,quotation,student,worker,labor-partner,retail-partner,student-partner,healthcare,inventory,repair,retail,finance')
  .split(',').map(value => value.trim()).filter(Boolean);

/** Modules outside the full matrix whose selectable workflows are sampled individually. */
const additionalChoiceModules = new Set([
  'architect-assistant', 'chat', 'company-knowledge', 'customer', 'legal-reference',
  'marketing', 'omni-inbox', 'resource', 'social-marketing',
]);

function shapeHasRequiredSelection(shape?: AssistantDataShape, requiredByField = false): boolean {
  if (!shape) return false;
  const required = requiredByField || Boolean(shape.required || shape.requiredWhen);
  if (required && (shape.reference || shape.options?.length)) return true;
  if (shape.type === 'array') {
    const requiredItems = required && (shape.minItems === undefined || shape.minItems > 0);
    if (requiredItems && (shape.items?.reference || shape.items?.options?.length)) return true;
    return shapeHasRequiredSelection(shape.items);
  }
  return Object.values(shape.keys || {}).some(child => shapeHasRequiredSelection(child));
}

function operationHasRequiredSelection(operation: typeof ASSISTANT_OPERATIONS[number]) {
  const workflow = defaultWorkflow(operation);
  return operation.fields.some(field => {
    const configured = workflow.fields.find(candidate => candidate.key === field.key);
    const selectable = Boolean(field.reference || field.options?.length);
    const required = Boolean(field.required || field.systemRequired || configured?.required || field.requiredWhen);
    const hasDefault = field.defaultValue !== undefined || configured?.defaultValue !== undefined;
    const nestedRequired = field.type === 'json' && shapeHasRequiredSelection(field.structure,
      Boolean(field.required || field.systemRequired || configured?.required || field.requiredWhen));
    return !hasDefault && (selectable && required || nestedRequired);
  });
}

/** Every required-choice workflow in the supplemental modules enters both matrices. */
export const functionMatrixChoiceOperationIds = new Set(ASSISTANT_OPERATIONS
  .filter(operation => !functionMatrixModules.includes(operation.module)
    && additionalChoiceModules.has(operation.module)
    && operationHasRequiredSelection(operation))
  .map(operation => operation.id));

export function isFunctionMatrixOperation(operation: { id: string; module: string }) {
  return functionMatrixModules.includes(operation.module) || functionMatrixChoiceOperationIds.has(operation.id);
}
