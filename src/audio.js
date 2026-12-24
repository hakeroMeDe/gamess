/** Synthesised sound: wind that follows speed, and short hits for rope, landing and splash. */
export class Audio {
  start() {
    if (this.ctx) return this.ctx.resume();
    const ctx = (this.ctx = new AudioContext()), noise = (this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)), data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    this.master = new GainNode(ctx, { gain: 0.5 });
    this.master.connect(ctx.destination);
    this.wind = this.#loop('bandpass', 400, 0.7);
    this.city = this.#loop('lowpass', 130, 0.4);
    this.city.gain.gain.value = 0.16;
  }

  #loop(type, frequency, Q) {
    const { ctx } = this, src = new AudioBufferSourceNode(ctx, { buffer: this.noise, loop: true }), filter = new BiquadFilterNode(ctx, { type, frequency, Q }), gain = new GainNode(ctx, { gain: 0 });
    src.connect(filter).connect(gain).connect(this.master);
    src.start();
    return { filter, gain };
  }

  update(speed) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, k = Math.min(1, speed / 55);
    this.wind.gain.gain.setTargetAtTime(k * k * 0.75, t, 0.12);
    this.wind.filter.frequency.setTargetAtTime(260 + 950 * k, t, 0.12);
  }

  hit(from, to, time, volume, type = 'bandpass') {
    if (!this.ctx) return;
    const { ctx } = this, t = ctx.currentTime, src = new AudioBufferSourceNode(ctx, { buffer: this.noise }), filter = new BiquadFilterNode(ctx, { type, frequency: from, Q: 1.6 }), gain = new GainNode(ctx, { gain: volume });
    filter.frequency.exponentialRampToValueAtTime(to, t + time);
    gain.gain.exponentialRampToValueAtTime(0.001, t + time);
    src.connect(filter).connect(gain).connect(this.master);
    src.start(t, Math.random());
    src.stop(t + time);
  }

  on({ type, impact = 0 }) {
    if (type === 'shoot') this.hit(900, 4200, 0.16, 0.5);
    if (type === 'attach') this.hit(2400, 300, 0.12, 0.6);
    if (type === 'release') this.hit(1800, 700, 0.1, 0.18);
    if (type === 'land') this.hit(260, 50, 0.22, Math.min(1, 0.2 + impact / 30), 'lowpass');
    if (type === 'splash') this.hit(1600, 220, 0.8, 0.8, 'lowpass');
  }
}
