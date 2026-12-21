import { PacketLog } from "./packet-log.js";
import { RecoveryBudget, recoveryMs, wrapRecovery } from "./recovery-wire.js";

type Storage = Pick<PacketLog, "put" | "read" | "clear">;

export class RecoveryBuffer {
  private log?: Storage;
  private written = 0;
  private sent = 0;
  private failed = false;
  private budget = new RecoveryBudget();
  private deadline = 0;
  private writing?: Promise<void>;
  private next?: ArrayBuffer;
  id = 0;
  flushing = false;
  needsKey = false;
  get count() {
    return this.written - this.sent;
  }
  get limited() {
    return this.failed || this.budget.full;
  }
  get collecting() {
    return !!this.id && !this.flushing && !this.limited;
  }

  start(id: number, log: Storage = new PacketLog(id)) {
    this.clear();
    this.id = id;
    this.log = log;
  }
  async retain(packet: ArrayBuffer) {
    const log = this.log;
    if (!this.collecting || !log) return;
    this.needsKey = true;
    if (!this.budget.reserve(packet.byteLength)) return;
    // The sender awaits the write. A slower device applies backpressure
    // without accumulating unbounded outstanding writes.
    const writing = log.put(this.written, packet).then(
      () => {
        if (this.log === log) this.written++;
      },
      () => {
        if (this.log === log) this.failed = true;
      },
    );
    this.writing = writing;
    await writing;
  }
  flush() {
    this.flushing = true;
    this.deadline = Date.now() + recoveryMs;
  }
  async pump(
    send: (packet: ArrayBuffer) => boolean,
    done: (id: number) => boolean,
  ) {
    const log = this.log;
    if (!this.flushing || !log) return;
    await this.writing;
    if (this.log !== log) return;
    const expired = Date.now() >= this.deadline;
    if (this.count && expired) this.failed = true;
    if (!this.count || expired) {
      // Studio has its own deadline if the socket cannot send "done".
      if (done(this.id) || expired) this.clear();
      return;
    }
    if (!this.next) {
      try {
        const packet = await log.read(this.sent);
        if (this.log !== log) return;
        this.next = wrapRecovery(this.id, packet);
      } catch {
        if (this.log === log) {
          this.sent++;
          this.next = undefined;
        }
        return;
      }
    }
    if (send(this.next)) {
      this.sent++;
      this.next = undefined;
    }
  }
  clear() {
    if (this.log && (this.writing || this.written))
      void this.log.clear().catch(() => {});
    this.log = undefined;
    this.budget = new RecoveryBudget();
    this.deadline = 0;
    this.next = undefined;
    this.writing = undefined;
    this.id = this.sent = this.written = 0;
    this.flushing = this.needsKey = this.failed = false;
  }
}
