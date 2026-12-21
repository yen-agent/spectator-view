import type { RecoveredFrame } from "./recovery";
import {
  ORIGINAL,
  DISPLAYS,
  TIMELINE,
  FINISHED,
  type Replay,
} from "./replay-data";
// Takes are written to IndexedDB while they record, one encoder chunk at a
// time. A closed tab can recover committed chunks. Nothing leaves
// the device: this is the browser's own storage for this site.
export type StoredClip = {
  slot?: number;
  label: string;
  type: string;
  name: string;
};
export type StoredTake = {
  key: string;
  id: number;
  startedAt: number;
  seconds: number;
  width: number;
  height: number;
  clips: StoredClip[];
  saved: boolean[];
  poster?: Blob;
  state: "recording" | "done";
  replay?: Replay;
  capturing?: boolean;
};

const DB = "spectator-takes";
let db: Promise<IDBDatabase | null> | undefined;
function open() {
  db ??= new Promise((resolve) => {
    if (typeof indexedDB === "undefined") return resolve(null);
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      const d = req.result;
      d.createObjectStore("takes", { keyPath: "key" });
      d.createObjectStore("chunks", { keyPath: ["key", "clip", "seq"] });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
    req.onblocked = () => resolve(null);
  });
  return db;
}
function done(tx: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error ?? Error("Storage failed"));
  });
}
async function write(store: string, fn: (s: IDBObjectStore) => void) {
  const d = await open();
  if (!d) throw Error("Browser storage is unavailable");
  const tx = d.transaction(store, "readwrite");
  fn(tx.objectStore(store));
  return done(tx);
}
export const store = {
  async available() {
    return !!(await open().catch(() => null));
  },
  putTake(take: StoredTake) {
    return write("takes", (s) => s.put(take));
  },
  async putChunk(
    key: string,
    clip: number,
    seq: number,
    data: Blob,
    meta?: StoredTake,
  ) {
    const d = await open();
    if (!d) throw Error("Browser storage is unavailable");
    // A recovery checkpoint must never describe a chunk that failed to commit.
    const tx = d.transaction(
      meta ? ["chunks", "takes"] : "chunks",
      "readwrite",
    );
    if (meta) tx.objectStore("takes").put(meta);
    tx.objectStore("chunks").put({ key, clip, seq, data });
    await done(tx);
  },
  async takes(): Promise<StoredTake[]> {
    const d = await open();
    if (!d) return [];
    const tx = d.transaction("takes");
    const req = tx.objectStore("takes").getAll();
    await done(tx);
    return (req.result as StoredTake[]).sort(
      (a, b) => b.startedAt - a.startedAt,
    );
  },
  async clip(key: string, clip: number, type: string, count = Infinity) {
    const d = await open();
    if (!d) throw Error("Browser storage is unavailable");
    // Page through native Blob references. Never read a whole video into JS
    // buffers, even when a take contains thousands of fragments.
    const pages: Blob[] = [];
    let next = 0;
    while (next < count) {
      const tx = d.transaction("chunks");
      const range = IDBKeyRange.bound([key, clip, next], [key, clip, Infinity]);
      const req = tx.objectStore("chunks").getAll(range, 32);
      await done(tx);
      const rows = req.result as { seq: number; data: Blob }[];
      for (const row of rows)
        if (row.seq !== next++) throw Error("Missing video fragment");
      pages.push(new Blob(rows.map((row) => row.data)));
      if (rows.length < 32) break;
    }
    if (Number.isFinite(count) && count !== next)
      throw Error("Incomplete video");
    return new Blob(pages, { type });
  },
  async fragment(key: string, clip: number, seq: number): Promise<Blob> {
    const d = await open();
    if (!d) throw Error("Storage unavailable");
    const tx = d.transaction("chunks");
    const req = tx.objectStore("chunks").get([key, clip, seq]);
    await done(tx);
    if (!req.result) throw Error("Missing recording fragment");
    return req.result.data;
  },
  // Negative display indices are reserved for late frames. The live
  // recording and recovery can write concurrently while Stop finalizes.
  async recoveryChunk(key: string, seq: number, data: Blob) {
    const d = await open();
    if (!d) throw Error("Storage unavailable");
    const tx = d.transaction(["takes", "chunks"], "readwrite");
    const req = tx.objectStore("takes").get(key);
    req.onsuccess = () => {
      if (!req.result?.capturing && !req.result?.replay) return tx.abort();
      tx.objectStore("chunks").put({ key, clip: DISPLAYS, seq, data });
    };
    await done(tx);
  },
  async addRecovery(key: string, frames: RecoveredFrame[]) {
    const d = await open();
    if (!d) return;
    const tx = d.transaction(["takes", "chunks"], "readwrite");
    const takes = tx.objectStore("takes");
    const chunks = tx.objectStore("chunks");
    const req = takes.get(key);
    let merged: Replay | undefined;
    req.onsuccess = () => {
      const meta = req.result as StoredTake | undefined;
      if (!meta?.replay) return;
      const replay = meta.replay;
      const displays = frames.map(({ capture, packet, slot }) => ({
        capture,
        packet,
        slot,
        arrival: capture,
        recovered: true,
      }));
      replay.frames += displays.length;
      const data = new Blob([
        JSON.stringify({ controls: [], poses: [], displays }),
      ]);
      chunks.put({ key, clip: TIMELINE, seq: replay.pages++, data });
      takes.put(meta);
      merged = replay;
    };
    await done(tx);
    return merged;
  },
  async outputChunk(key: string, seq: number, data: Blob) {
    const d = await open();
    if (!d) throw Error("Storage unavailable");
    const tx = d.transaction(["takes", "chunks"], "readwrite");
    const req = tx.objectStore("takes").get(key);
    req.onsuccess = () => {
      if (!req.result?.replay) return tx.abort();
      tx.objectStore("chunks").put({ key, clip: FINISHED, seq, data });
    };
    await done(tx);
  },
  async clearOutput(key: string) {
    await write("chunks", (s) =>
      s.delete(
        IDBKeyRange.bound([key, FINISHED, 0], [key, FINISHED, Infinity]),
      ),
    );
  },
  // A single transaction keeps deletion, downloads and worker completion
  // from overwriting one another when an export finishes in the background.
  async finishReplay(key: string, clip?: StoredClip) {
    const d = await open();
    if (!d) throw Error("Storage unavailable");
    const tx = d.transaction(["takes", "chunks"], "readwrite");
    const takes = tx.objectStore("takes");
    const req = takes.get(key);
    req.onsuccess = () => {
      const meta = req.result as StoredTake | undefined;
      if (meta?.clips.some((c) => c.slot === FINISHED)) return;
      if (clip && !meta?.replay) return tx.abort();
      if (meta) {
        delete meta.replay;
        if (clip) {
          meta.clips.push(clip);
          meta.saved.push(false);
        }
        takes.put(meta);
      }
      tx.objectStore("chunks").delete(
        IDBKeyRange.bound(
          [key, ORIGINAL, 0],
          [key, clip && meta ? FINISHED - 1 : FINISHED, Infinity],
        ),
      );
    };
    await done(tx);
  },
  // If a tab was closed before a take was finalized, only the quick
  // recording is recoverable. Remove its incomplete sources once the
  // original recording tab no longer owns them.
  async recover(key: string) {
    if (!navigator.locks) return true;
    return navigator.locks.request(
      "capture:" + key,
      { ifAvailable: true },
      async (lock) => {
        if (!lock) return false;
        const d = await open();
        if (!d) return false;
        const tx = d.transaction(["takes", "chunks"], "readwrite");
        const takes = tx.objectStore("takes");
        const req = takes.get(key);
        req.onsuccess = () => {
          const take = req.result as StoredTake | undefined;
          if (!take?.capturing) return;
          delete take.capturing;
          takes.put(take);
          tx.objectStore("chunks").delete(
            IDBKeyRange.bound([key, ORIGINAL, 0], [key, FINISHED, Infinity]),
          );
        };
        await done(tx);
        return true;
      },
    );
  },
  async markSaved(key: string, index: number) {
    await write("takes", (s) => {
      const req = s.get(key);
      req.onsuccess = () => {
        if (!req.result) return;
        req.result.saved[index] = true;
        s.put(req.result);
      };
    });
  },
  async remove(key: string) {
    const d = await open();
    if (!d) return;
    const tx = d.transaction(["takes", "chunks"], "readwrite");
    tx.objectStore("takes").delete(key);
    tx.objectStore("chunks").delete(
      IDBKeyRange.bound([key, 0, 0], [key, Infinity, Infinity]),
    );
    await done(tx);
  },
  persist() {
    void navigator.storage?.persist?.().catch(() => false);
  },
};
