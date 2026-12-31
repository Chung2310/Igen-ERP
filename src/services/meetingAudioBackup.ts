// Pending audio is isolated by account, meeting and recorder segment. Keep the
// same sequence number when a tab dies between the upload and its acknowledgement.
export type AudioPart = { account: string; id: string; segment: string; seq: number; blob: Blob; synced?: boolean };
export type LocalRecording = { id: string; segments: string[]; createdAt: string };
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
  async list(account: string): Promise<LocalRecording[]> {
    if (typeof indexedDB === "undefined") return [];
    const keys = await transaction("readonly", store => store.getAllKeys(IDBKeyRange.bound([account], [account, []])));
    const groups = new Map<string, Set<string>>();
    for (const key of keys) {
      const [, id, segment] = key as string[];
      if (!/^\d{13}\.(webm|ogg|m4a|mp3|wav)$/.test(segment)) continue;
      if (!groups.has(id)) groups.set(id, new Set());
      groups.get(id)!.add(segment);
    }
    return Array.from(groups, ([id, names]) => {
      const segments = [...names];
      return { id, segments, createdAt: new Date(Number(segments[0].split(".")[0])).toISOString() };
    });
  },
  async audio(account: string, id: string, segment: string) {
    const parts: AudioPart[] = await transaction("readonly", store =>
      store.getAll(IDBKeyRange.bound([account, id, segment], [account, id, segment, []])));
    if (!parts.length) throw new Error("Không tìm thấy âm thanh trên máy.");
    const type = segment.endsWith(".m4a") ? "audio/mp4" : "audio/" + segment.split(".").pop();
    return new Blob(parts.map(part => part.blob), { type });
  },
  clear(account: string, id: string) {
    return transaction("readwrite", store => store.delete(range(account, id)));
  },
  async parts(account: string, id: string): Promise<AudioPart[]> {
    if (typeof indexedDB === "undefined") return [];
    return transaction("readonly", store => store.getAll(range(account, id)));
  },
};
