// The relay is ordered. Keep only the next packet in memory and spill
// retained frames to the app's own origin until the viewer asks for them.
let db: Promise<IDBDatabase> | undefined;
function database() {
  return (db ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open("spectator-pending", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("frames");
    req.onerror = req.onblocked = () =>
      reject(Error("Frame storage unavailable"));
    req.onsuccess = () => {
      const connection = req.result;
      connection.onversionchange = () => {
        connection.close();
        db = undefined;
      };
      // A crashed tab may not have had time to clear its temporary packets.
      // No pairing can outlive the one-hour relay session.
      connection
        .transaction("frames", "readwrite")
        .objectStore("frames")
        .delete(IDBKeyRange.upperBound([Date.now() - 3600000, Infinity]));
      resolve(connection);
    };
  }));
}
function done(tx: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () =>
      reject(tx.error ?? Error("Frame storage failed"));
  });
}

export class PacketLog {
  private created = Date.now();
  private closed = false;
  constructor(private id: number) {}
  async put(seq: number, frame: ArrayBuffer) {
    const connection = await database();
    if (this.closed) return;
    const tx = connection.transaction("frames", "readwrite");
    tx.objectStore("frames").put(frame, [this.created, this.id, seq]);
    await done(tx);
  }
  async read(seq: number): Promise<ArrayBuffer> {
    const connection = await database();
    const tx = connection.transaction("frames");
    const result = tx.objectStore("frames").get([this.created, this.id, seq]);
    await done(tx);
    if (!result.result) throw Error("Missing frame");
    return result.result;
  }
  async clear() {
    this.closed = true;
    const connection = await database();
    const tx = connection.transaction("frames", "readwrite");
    tx.objectStore("frames").delete(
      IDBKeyRange.bound(
        [this.created, this.id, 0],
        [this.created, this.id, Infinity],
      ),
    );
    await done(tx);
  }
}
