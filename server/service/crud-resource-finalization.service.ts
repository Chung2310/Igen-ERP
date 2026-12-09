import type { ManagedUploadActor } from "./managed-upload.service";
import {
  sourceUploadFinalizer,
  type FinalizeSourceUploadsInput,
} from "./source-upload-finalizer.service";
import { resourceIndexingService } from "./resource-indexing.service";

interface SourceFinalizer {
  finalize(actor: ManagedUploadActor, input: FinalizeSourceUploadsInput): Promise<unknown[]>;
}

interface SourceLifecycle {
  trashSourceRecordResources(companyCode: string, sourceType: string, sourceRecordId: string): Promise<number>;
}

function collectCrudUploads(modelName: string, item: any): Array<{ uploadToken?: string; sourceField: string }> {
  if (!item) return [];
  if (modelName === "hr-leave-templates") {
    return item.uploadToken ? [{ uploadToken: item.uploadToken, sourceField: "file" }] : [];
  }
  if (modelName === "hr-leave-applications") {
    return (item.attachments || []).flatMap((attachment: any, index: number) =>
      attachment?.uploadToken ? [{ uploadToken: attachment.uploadToken, sourceField: `attachments.${index}` }] : [],
    );
  }
  if (modelName === "training-courses") {
    return (item.lessons || []).flatMap((lesson: any, index: number) => [
      ...(lesson?.uploadToken ? [{ uploadToken: lesson.uploadToken, sourceField: `lessons.${index}` }] : []),
      ...(lesson?.attachments || []).flatMap((attachment: any, fileIndex: number) =>
        attachment?.uploadToken
          ? [{ uploadToken: attachment.uploadToken, sourceField: `lessons.${index}.attachments.${fileIndex}` }]
          : [],
      ),
    ]);
  }
  if (modelName === "products") {
    return item.uploadToken ? [{ uploadToken: item.uploadToken, sourceField: "image" }] : [];
  }
  return [];
}

function collectExistingUploadTokens(modelName: string, rawPreviousItem: any): Set<string> {
  if (!rawPreviousItem) return new Set();
  const previousItem = typeof rawPreviousItem?.toObject === "function" ? rawPreviousItem.toObject() : rawPreviousItem;
  return new Set(
    collectCrudUploads(modelName, previousItem)
      .map((entry) => String(entry.uploadToken || "").trim())
      .filter(Boolean),
  );
}

export function createCrudResourceFinalizationService(finalizer: SourceFinalizer, lifecycle?: SourceLifecycle) {
  return {
    async finalize(modelName: string, rawItem: any, actor: ManagedUploadActor, previousRawItem?: any) {
      const item = typeof rawItem?.toObject === "function" ? rawItem.toObject() : rawItem;
      const sourceRecordId = String(item?._id || item?.id || "");
      if (!sourceRecordId) return [];

      const existingTokens = collectExistingUploadTokens(modelName, previousRawItem);
      const filterNewUploads = (uploads: Array<{ uploadToken?: string; sourceField: string }>) =>
        uploads.filter((entry) => {
          const token = String(entry.uploadToken || "").trim();
          return Boolean(token) && !existingTokens.has(token);
        });

      if (modelName === "hr-leave-templates") {
        const uploads = filterNewUploads(collectCrudUploads(modelName, item));
        if (!uploads.length) return [];
        return finalizer.finalize(actor, {
          entityType: "leave-template",
          entityId: sourceRecordId,
          entityLabel: item.name || "Biểu mẫu nhân sự",
          sourceRecordId,
          uploads,
        });
      }
      if (modelName === "hr-leave-applications") {
        const uploads = filterNewUploads(collectCrudUploads(modelName, item));
        if (!uploads.length) return [];
        return finalizer.finalize(actor, {
          entityType: "employee",
          entityId: String(item.employeeId || sourceRecordId),
          entityLabel: item.employeeName || "Nhân viên",
          sourceRecordId,
          uploads,
        });
      }
      if (modelName === "training-courses") {
        const uploads = filterNewUploads(collectCrudUploads(modelName, item));
        if (!uploads.length) return [];
        return finalizer.finalize(actor, {
          entityType: "training-course",
          entityId: sourceRecordId,
          entityLabel: item.title || "Khóa đào tạo",
          sourceRecordId,
          uploads,
        });
      }
      if (modelName === "products") {
        const uploads = filterNewUploads(collectCrudUploads(modelName, item));
        if (!uploads.length) return [];
        return finalizer.finalize(actor, {
          entityType: "product",
          entityId: sourceRecordId,
          entityLabel: [item.sku, item.name].filter(Boolean).join(" - ") || "Sản phẩm",
          sourceRecordId,
          uploads,
        });
      }
      return [];
    },

    async trash(modelName: string, rawItem: any, actor: ManagedUploadActor) {
      if (!lifecycle) return 0;
      const item = typeof rawItem?.toObject === "function" ? rawItem.toObject() : rawItem;
      const sourceRecordId = String(item?._id || item?.id || "");
      if (!sourceRecordId) return 0;
      const sourceTypeByModel: Record<string, string> = {
        "hr-leave-templates": "hr.leave",
        "hr-leave-applications": "hr.leave",
        "training-courses": "hr.training",
        products: "inventory.product",
      };
      const sourceType = sourceTypeByModel[modelName];
      if (!sourceType) return 0;
      return lifecycle.trashSourceRecordResources(actor.companyCode, sourceType, sourceRecordId);
    },
  };
}

export const crudResourceFinalizationService = createCrudResourceFinalizationService(sourceUploadFinalizer, resourceIndexingService);
