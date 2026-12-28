import type { LeadContractReport } from "../../../../../../shared/marketing-suite/telecom-invoice";

function transact<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => () => T): Promise<T> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("igen-contract-reconciliation", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("reports");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      try {
        const tx = db.transaction("reports", mode);
        tx.onabort = () => reject(tx.error);
        const result = run(tx.objectStore("reports"));
        tx.oncomplete = () => resolve(result());
      } catch (error) {
        reject(error);
      } finally {
        db.close();
      }
    };
  });
}

export function updateReports(scope: string, expired: string[], id?: string, report?: LeadContractReport) {
  return transact("readwrite", store => {
    if (id && report) store.put(report, [scope, id]);
    for (const old of expired) store.delete([scope, old]);
    return () => undefined;
  });
}

export function readReport(scope: string, id: string) {
  return transact("readonly", store => {
    const request = store.get([scope, id]);
    return () => request.result as LeadContractReport | undefined;
  });
}
