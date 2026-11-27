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

export async function saveImportedArchiveToDb(
  summary: ArchiveSummary,
  conversations: Conversation[],
  voiceNotes: VoiceNote[],
  blobsByNoteId: Map<string, Uint8Array>,
  replaceExisting = true
): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(
    [STORE_ARCHIVES, STORE_CONVERSATIONS, STORE_VOICE_NOTES, STORE_AUDIO_BLOBS],
    "readwrite"
  );

  const archStore = tx.objectStore(STORE_ARCHIVES);
  const convStore = tx.objectStore(STORE_CONVERSATIONS);
  const noteStore = tx.objectStore(STORE_VOICE_NOTES);
  const blobStore = tx.objectStore(STORE_AUDIO_BLOBS);

  if (replaceExisting) {
    archStore.clear();
    convStore.clear();
    noteStore.clear();
    blobStore.clear();
  }

  archStore.put(summary);
  for (const conv of conversations) {
    convStore.put(conv);
  }
  for (const note of voiceNotes) {
    noteStore.put(note);
    const bytes = blobsByNoteId.get(note.id);
    if (bytes) {
      blobStore.put({
        noteId: note.id,
        originalBytes: bytes,
        mimeType: note.mimeType,
      } satisfies StoredAudioRecord);
    }
  }

  await txDone(tx);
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

export async function saveDerivedMp3ToDb(
  noteId: string,
  mp3Bytes: Uint8Array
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
      derivedMp3Bytes: mp3Bytes,
    });
  }
  await txDone(tx);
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
