// The worklet runs in a 16 kHz context. Send exactly 100 milliseconds per chunk.
class Capture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = new Int16Array(1600);
    this.at = 0;
    this.muted = false;
    this.port.onmessage = ({ data }) => {
      this.at = 0;
      this.muted = data;
    };
  }
  process(inputs) {
    const channels = inputs[0];
    if (!this.muted && channels?.length) {
      const samples = channels[0];
      for (let i = 0; i < samples.length; i++) {
        const x = Math.min(1, Math.max(-1, samples[i]));
        this.buffer[this.at++] = Math.round(x * (x < 0 ? 32768 : 32767));
        if (this.at === 1600) {
          this.port.postMessage(this.buffer.buffer, [this.buffer.buffer]);
          this.buffer = new Int16Array(1600);
          this.at = 0;
        }
      }
    }
    return true;
  }
}
registerProcessor("adaptive-capture", Capture);
