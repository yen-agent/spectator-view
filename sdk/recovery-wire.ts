// Per take, counting only compressed display packets absent from the live
// feed. Apply the same budget before storing on either side of the relay.
export const recoveryBytes = 200_000_000;
export const recoveryFrames = 36_000;
export const recoveryMs = 20 * 60 * 1000;

export class RecoveryBudget {
  private bytes = 0;
  private frames = 0;
  full = false;

  reserve(size: number) {
    if (this.full || size > recoveryBytes - this.bytes) {
      this.full = true;
      return false;
    }
    this.bytes += size;
    this.frames++;
    this.full = this.frames >= recoveryFrames || this.bytes >= recoveryBytes;
    return true;
  }
}

const MAGIC = 0x53565231; // SVR1 wrapping a normal SVV1 or SVJ1 packet
export type RecoveryCommand = {
  id: number;
  action: "start" | "flush" | "cancel";
};
export function validRecoveryId(id: unknown): id is number {
  return (
    typeof id === "number" && Number.isInteger(id) && id > 0 && id <= 0xffffffff
  );
}
export function recoveryId(data: ArrayBuffer) {
  if (data.byteLength < 32) return 0;
  const header = new DataView(data);
  return header.getUint32(0) === MAGIC ? header.getUint32(4) : 0;
}
export function wrapRecovery(id: number, packet: ArrayBuffer) {
  const data = new ArrayBuffer(8 + packet.byteLength);
  const header = new DataView(data);
  header.setUint32(0, MAGIC);
  header.setUint32(4, id);
  new Uint8Array(data, 8).set(new Uint8Array(packet));
  return data;
}
