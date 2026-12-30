// Pending audio is isolated by account, meeting and recorder segment. Keep the
// same sequence number when a tab dies between the upload and its acknowledgement.
export type AudioPart = { account: string; id: string; segment: string; seq: number; blob: Blob };
const storeName = "parts";
let connection: Promise<IDBDatabase> | undefined;

function open() {
  if (!connection) {
    connection = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("igen-meeting-uploads", 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore(storeName, { keyPath: ["account", "id", "segment", "seq"] });
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => { db.close(); connection = undefined; };
        db.onclose = () => { connection = undefined; };
        resolve(db);
      };
      request.onerror = () => reject(request.error);
    }).catch(error => { connection = undefined; throw error; });
  }
  return connection;
}

async function transaction<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>) {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(storeName, mode, { durability: "strict" });
    const request = run(tx.objectStore(storeName));
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error ?? request.error);
  });
}

function range(account: string, id: string) {
  return IDBKeyRange.bound([account, id], [account, id, []]);
}

export const meetingAudioBackup = {
  put(part: AudioPart) {
    return transaction("readwrite", store => store.put(part));
  },
  remove({ account, id, segment, seq }: AudioPart) {
    return transaction("readwrite", store => store.delete([account, id, segment, seq]));
  },
  clear(account: string, id: string) {
    return transaction("readwrite", store => store.delete(range(account, id)));
  },
  async pending(account: string, id: string): Promise<AudioPart[]> {
    if (typeof indexedDB === "undefined") return [];
    return transaction("readonly", store => store.getAll(range(account, id)));
  },
};
