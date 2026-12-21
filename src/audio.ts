import { from64, timestamp } from "../sdk/protocol";
import type { Sound } from "./sync";
/** Mix narration and optional app audio into the file only, with no speaker feedback. */
export class Mix {
  private context?: AudioContext;
  private mic?: GainNode;
  private app?: GainNode;
  private appDelay?: DelayNode;
  private analyser?: AnalyserNode;
  private data = new Float32Array(512);
  level() {
    if (!this.analyser) return 0;
    this.analyser.getFloatTimeDomainData(this.data);
    return Math.min(
      1,
      Math.sqrt(
        this.data.reduce((sum, v) => sum + v * v, 0) / this.data.length,
      ) * 5,
    );
  }
  syncApp(ms: number) {
    if (this.appDelay && this.context)
      this.appDelay.delayTime.setTargetAtTime(
        ms / 1000,
        this.context.currentTime,
        0.015,
      );
  }
  private output?: MediaStreamAudioDestinationNode;
  private delay?: DelayNode;
  private nextAudio = 0;
  async prepare() {
    this.close();
    const ctx = (this.context = new AudioContext());
    this.output = ctx.createMediaStreamDestination();
    this.app = ctx.createGain();
    this.mic = ctx.createGain();
    this.delay = ctx.createDelay(1);
    this.appDelay = ctx.createDelay(1);
    this.app.connect(this.appDelay).connect(this.output);
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 512;
    this.mic.connect(this.analyser);
    this.mic.connect(this.delay).connect(this.output);
    await ctx.resume();
    if (ctx.state !== "running")
      throw Error(
        "Audio could not start. Enable audio access or turn off audio for this take.",
      );
  }
  start(mic: MediaStream | null, delay: number) {
    if (!this.context || !this.output || !this.mic || !this.delay)
      return undefined;
    this.useMic(mic);
    this.delay.delayTime.setValueAtTime(delay / 1000, this.context.currentTime);
    return this.output.stream;
  }
  private source?: MediaStreamAudioSourceNode;
  /** Switch the narration input without interrupting the recorded stream. */
  useMic(mic: MediaStream | null) {
    this.source?.disconnect();
    this.source = undefined;
    if (!this.context || !this.mic || !mic?.getAudioTracks().length) return;
    this.source = this.context.createMediaStreamSource(mic);
    this.source.connect(this.mic);
  }
  syncMic(ms: number) {
    if (!this.delay || !this.context) return;
    const param = this.delay.delayTime;
    const now = this.context.currentTime;
    const from = param.value;
    param.cancelScheduledValues(now);
    param.setValueAtTime(from, now);
    param.linearRampToValueAtTime(ms / 1000, now + 0.033);
  }
  volume(mic: number, app: number) {
    if (this.mic) this.mic.gain.value = mic;
    if (this.app) this.app.gain.value = app;
  }
  play(m: Sound, when: number) {
    const ctx = this.context;
    if (!ctx || !this.app) return;
    const delta = (when - timestamp()) / 1000;
    if (delta < -0.4 || delta > 1.5) return;
    let t = ctx.currentTime + Math.max(0, delta);
    if (m.type === "cue") {
      const osc = ctx.createOscillator(),
        gain = ctx.createGain();
      osc.frequency.value = { select: 660, success: 880, error: 230 }[m.sound];
      gain.gain.setValueAtTime(0.12, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
      osc.connect(gain).connect(this.app);
      osc.start(t);
      osc.stop(t + 0.13);
    } else {
      const bytes = from64(m.data);
      if (bytes.length !== 8192) return;
      const pcm = new Int16Array(bytes.buffer),
        buf = ctx.createBuffer(1, pcm.length, m.rate),
        out = buf.getChannelData(0);
      for (let i = 0; i < pcm.length; i++) out[i] = pcm[i] / 32768;
      const source = ctx.createBufferSource();
      source.buffer = buf;
      source.connect(this.app);
      if (Math.abs(this.nextAudio - t) < 0.035)
        t = Math.max(ctx.currentTime, this.nextAudio);
      source.start(t);
      this.nextAudio = t + buf.duration;
    }
  }
  close() {
    this.nextAudio = 0;
    if (this.context) void this.context.close().catch(() => {});
    this.context = undefined;
    this.output = undefined;
    this.app = undefined;
    this.analyser = undefined;
    this.appDelay = undefined;
    this.mic = undefined;
    this.source = undefined;
    this.delay = undefined;
  }
}
