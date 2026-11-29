import type { ArchiveSummary, Conversation, VoiceNote } from "@/types/archive";

const DB_NAME = "voicevault_db";
const DB_VERSION = 1;

const STORE_ARCHIVES = "archives";
const STORE_CONVERSATIONS = "conversations";
const STORE_VOICE_NOTES = "voiceNotes";
const STORE_AUDIO_BLOBS = "audioBlobs";

export interface StoredAudioRecord {
  noteId: string;
  originalBytes: Uint8Array;
  mimeType: string;
  derivedMp3Bytes?: Uint8Array;
  derivedPlayableWavBytes?: Uint8Array;
}

export interface LoadedArchiveState {
  summary: ArchiveSummary | null;
  conversations: Conversation[];
  voiceNotes: VoiceNote[];
}

let cachedDbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (cachedDbPromise) {
    return cachedDbPromise;
  }

  cachedDbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      cachedDbPromise = null;
      reject(new Error("IndexedDB is unavailable in this environment."));
      return;
    }

    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_ARCHIVES)) {
        db.createObjectStore(STORE_ARCHIVES, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(STORE_CONVERSATIONS)) {
        db.createObjectStore(STORE_CONVERSATIONS, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(STORE_VOICE_NOTES)) {
        db.createObjectStore(STORE_VOICE_NOTES, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(STORE_AUDIO_BLOBS)) {
        db.createObjectStore(STORE_AUDIO_BLOBS, { keyPath: "noteId" });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        cachedDbPromise = null;
      };
      db.onclose = () => {
        cachedDbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      cachedDbPromise = null;
      reject(req.error ?? new Error("Failed to open IndexedDB"));
    };
  });

  return cachedDbPromise;
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error("Transaction aborted"));
  });
}

const AUDIO_BLOB_WRITE_BATCH_SIZE = 25;

function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

export async function saveImportedArchiveToDb(
  summary: ArchiveSummary,
  conversations: Conversation[],
  voiceNotes: VoiceNote[],
  blobsByNoteId: Map<string, Uint8Array>,
  replaceExisting = true
): Promise<void> {
  const db = await openDb();
  const metaStores = replaceExisting
    ? [STORE_ARCHIVES, STORE_CONVERSATIONS, STORE_VOICE_NOTES, STORE_AUDIO_BLOBS]
    : [STORE_ARCHIVES, STORE_CONVERSATIONS, STORE_VOICE_NOTES];
  const metaTx = db.transaction(metaStores, "readwrite");

  const archStore = metaTx.objectStore(STORE_ARCHIVES);
  const convStore = metaTx.objectStore(STORE_CONVERSATIONS);
  const noteStore = metaTx.objectStore(STORE_VOICE_NOTES);

  if (replaceExisting) {
    archStore.clear();
    convStore.clear();
    noteStore.clear();
    metaTx.objectStore(STORE_AUDIO_BLOBS).clear();
  }

  archStore.put(summary);
  for (const conv of conversations) {
    convStore.put(conv);
  }
  for (const note of voiceNotes) {
    noteStore.put(note);
  }

  await txDone(metaTx);

  // Batch heavy binary audio blobs into small IndexedDB transactions so mobile
  // browsers do not exhaust memory or stall long transactions.
  const notesWithBlobs: Array<{ note: VoiceNote; bytes: Uint8Array }> = [];
  for (const note of voiceNotes) {
    const bytes = blobsByNoteId.get(note.id);
    if (bytes) notesWithBlobs.push({ note, bytes });
  }

  for (let i = 0; i < notesWithBlobs.length; i += AUDIO_BLOB_WRITE_BATCH_SIZE) {
    const batch = notesWithBlobs.slice(i, i + AUDIO_BLOB_WRITE_BATCH_SIZE);
    const blobTx = db.transaction([STORE_AUDIO_BLOBS], "readwrite");
    const blobStore = blobTx.objectStore(STORE_AUDIO_BLOBS);
    for (const { note, bytes } of batch) {
      blobStore.put({
        noteId: note.id,
        originalBytes: bytes,
        mimeType: note.mimeType,
      } satisfies StoredAudioRecord);
    }
    await txDone(blobTx);
    if (i + AUDIO_BLOB_WRITE_BATCH_SIZE < notesWithBlobs.length) {
      await yieldToEventLoop();
    }
  }
}

export async function loadArchiveStateFromDb(): Promise<LoadedArchiveState> {
  const db = await openDb();
  const tx = db.transaction(
    [STORE_ARCHIVES, STORE_CONVERSATIONS, STORE_VOICE_NOTES],
    "readonly"
  );

  const [archives, conversations, voiceNotes] = await Promise.all([
    reqToPromise(tx.objectStore(STORE_ARCHIVES).getAll()) as Promise<
      ArchiveSummary[]
    >,
    reqToPromise(tx.objectStore(STORE_CONVERSATIONS).getAll()) as Promise<
      Conversation[]
    >,
    reqToPromise(tx.objectStore(STORE_VOICE_NOTES).getAll()) as Promise<
      VoiceNote[]
    >,
  ]);

  const sortedArchives = [...archives].sort(
    (a, b) => b.importedAt - a.importedAt
  );

  return {
    summary: sortedArchives[0] ?? null,
    conversations,
    voiceNotes,
  };
}

export async function saveVoiceNoteToDb(note: VoiceNote): Promise<void> {
  const db = await openDb();
  const tx = db.transaction([STORE_VOICE_NOTES], "readwrite");
  tx.objectStore(STORE_VOICE_NOTES).put(note);
  await txDone(tx);
}

export async function saveVoiceNotesBulkToDb(notes: VoiceNote[]): Promise<void> {
  if (notes.length === 0) return;
  const db = await openDb();
  const tx = db.transaction([STORE_VOICE_NOTES], "readwrite");
  const store = tx.objectStore(STORE_VOICE_NOTES);
  for (const n of notes) store.put(n);
  await txDone(tx);
}

export async function deleteVoiceNotesFromDb(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const db = await openDb();
  const tx = db.transaction(
    [STORE_VOICE_NOTES, STORE_AUDIO_BLOBS],
    "readwrite"
  );
  const noteStore = tx.objectStore(STORE_VOICE_NOTES);
  const blobStore = tx.objectStore(STORE_AUDIO_BLOBS);
  for (const id of ids) {
    noteStore.delete(id);
    blobStore.delete(id);
  }
  await txDone(tx);
}

export async function getAudioRecordFromDb(
  noteId: string
): Promise<StoredAudioRecord | null> {
  const db = await openDb();
  const tx = db.transaction([STORE_AUDIO_BLOBS], "readonly");
  const record = (await reqToPromise(
    tx.objectStore(STORE_AUDIO_BLOBS).get(noteId)
  )) as StoredAudioRecord | undefined;
  return record ?? null;
}

async function patchAudioRecordInDb(
  noteId: string,
  patch: Partial<Pick<StoredAudioRecord, "derivedMp3Bytes" | "derivedPlayableWavBytes">>
): Promise<void> {
  const db = await openDb();
  const tx = db.transaction([STORE_AUDIO_BLOBS], "readwrite");
  const store = tx.objectStore(STORE_AUDIO_BLOBS);
  const existing = (await reqToPromise(store.get(noteId))) as
    | StoredAudioRecord
    | undefined;
  if (existing) {
    store.put({
      ...existing,
      ...patch,
    });
  }
  await txDone(tx);
}

export async function saveDerivedMp3ToDb(
  noteId: string,
  mp3Bytes: Uint8Array
): Promise<void> {
  await patchAudioRecordInDb(noteId, { derivedMp3Bytes: mp3Bytes });
}

export async function saveDerivedPlayableWavToDb(
  noteId: string,
  wavBytes: Uint8Array
): Promise<void> {
  await patchAudioRecordInDb(noteId, { derivedPlayableWavBytes: wavBytes });
}

export async function clearAllArchiveDataFromDb(): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(
    [STORE_ARCHIVES, STORE_CONVERSATIONS, STORE_VOICE_NOTES, STORE_AUDIO_BLOBS],
    "readwrite"
  );
  tx.objectStore(STORE_ARCHIVES).clear();
  tx.objectStore(STORE_CONVERSATIONS).clear();
  tx.objectStore(STORE_VOICE_NOTES).clear();
  tx.objectStore(STORE_AUDIO_BLOBS).clear();
  await txDone(tx);
}

export interface DeviceStorageStatus {
  supported: boolean;
  persisted: boolean;
  usageBytes: number | null;
  quotaBytes: number | null;
}

export async function getDeviceStorageStatus(): Promise<DeviceStorageStatus> {
  if (typeof navigator === "undefined" || !("storage" in navigator)) {
    return {
      supported: false,
      persisted: false,
      usageBytes: null,
      quotaBytes: null,
    };
  }

  let persisted = false;
  let usageBytes: number | null = null;
  let quotaBytes: number | null = null;

  try {
    if (typeof navigator.storage.persisted === "function") {
      persisted = await navigator.storage.persisted();
    }
  } catch {
    // Ignore permission errors
  }

  try {
    if (typeof navigator.storage.estimate === "function") {
      const est = await navigator.storage.estimate();
      usageBytes = typeof est.usage === "number" ? est.usage : null;
      quotaBytes = typeof est.quota === "number" ? est.quota : null;
    }
  } catch {
    // Ignore estimate errors
  }

  return {
    supported: true,
    persisted,
    usageBytes,
    quotaBytes,
  };
}

export async function requestPersistentStorage(): Promise<boolean> {
  if (
    typeof navigator === "undefined" ||
    !("storage" in navigator) ||
    typeof navigator.storage.persist !== "function"
  ) {
    return false;
  }

  try {
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}
