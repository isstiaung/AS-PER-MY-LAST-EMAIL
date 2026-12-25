// Runs on the audio thread: one loudness value per ~2.7 ms of microphone input.
class Env extends AudioWorkletProcessor {
  constructor() { super(); this.e = []; this.t = 0; }
  process(inputs) {
    const ch = inputs[0][0];
    if (ch) {
      let s = 0;
      for (let i = 0; i < ch.length; i++) s += ch[i] * ch[i];
      if (!this.e.length) this.t = currentTime;
      this.e.push(s / ch.length);
      if (this.e.length >= 2) {
        this.port.postMessage({ t: this.t, dt: ch.length / sampleRate, e: this.e });
        this.e = [];
      }
    }
    return true;
  }
}
registerProcessor('env', Env);
