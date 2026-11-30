export interface AssistantConversationAttachmentReference {
  id: string;
  fileName: string;
}

interface StoredAssistantConversationAttachment extends AssistantConversationAttachmentReference {
  blob: Blob;
  type: string;
  lastModified: number;
}

const databaseName = "igen-erp-assistant-conversation-attachments";
const storeName = "attachments";
const databaseVersion = 1;

function openDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") return Promise.reject(new Error("Bộ nhớ tệp đính kèm không khả dụng."));
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, databaseVersion);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(storeName)) database.createObjectStore(storeName, { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Không thể mở bộ nhớ tệp đính kèm."));
    request.onblocked = () => reject(new Error("Bộ nhớ tệp đính kèm đang bị khóa."));
  });
}

export async function storeAssistantConversationAttachments(references: AssistantConversationAttachmentReference[], files: File[]): Promise<void> {
  if (references.length !== files.length) throw new Error("Danh sách tệp đính kèm không khớp.");
  if (!references.length) return;
  const database = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(storeName, "readwrite");
      const store = transaction.objectStore(storeName);
      references.forEach((reference, index) => {
        const file = files[index];
        const record: StoredAssistantConversationAttachment = {
          ...reference,
          blob: file,
          type: file.type,
          lastModified: file.lastModified,
        };
        store.put(record);
      });
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error || new Error("Không thể lưu tệp đính kèm."));
      transaction.onabort = () => reject(transaction.error || new Error("Không thể lưu tệp đính kèm."));
    });
  } finally {
    database.close();
  }
}

export async function readAssistantConversationAttachment(id: string): Promise<File | null> {
  const database = await openDatabase();
  try {
    const record = await new Promise<StoredAssistantConversationAttachment | undefined>((resolve, reject) => {
      const request = database.transaction(storeName, "readonly").objectStore(storeName).get(id);
      request.onsuccess = () => resolve(request.result as StoredAssistantConversationAttachment | undefined);
      request.onerror = () => reject(request.error || new Error("Không thể đọc tệp đính kèm."));
    });
    if (!record || !(record.blob instanceof Blob)) return null;
    return new File([record.blob], record.fileName, { type: record.type, lastModified: record.lastModified });
  } finally {
    database.close();
  }
}
