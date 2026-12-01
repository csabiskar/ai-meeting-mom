const TARGET_SAMPLE_RATE = 16000;
const CHUNK_SAMPLES = 800; // 50ms at 16kHz = 1600 bytes of 16-bit PCM

class PcmAudioProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ratio = sampleRate / TARGET_SAMPLE_RATE;
    this.readPos = 0;
    this.tail = [];
    this.pcmChunk = new Int16Array(CHUNK_SAMPLES);
    this.chunkOffset = 0;
  }

  process(inputs) {
    const channelData = inputs[0]?.[0];
    if (!channelData || channelData.length === 0) {
      return true;
    }

    // 1. Prepend leftover samples from the previous 128-sample frame so interpolation never breaks at boundaries.
    const samples = this.tail.length > 0 ? this.tail.concat(Array.from(channelData)) : channelData;

    // 2. Resample from the browser's hardware sample rate down to 16kHz mono via linear interpolation.
    while (this.readPos + 1 < samples.length) {
      const idx = Math.floor(this.readPos);
      const frac = this.readPos - idx;
      const interpolated = samples[idx] + frac * (samples[idx + 1] - samples[idx]);

      // 3. Clamp Float32 [-1, 1] and convert to signed 16-bit little-endian integer.
      const clamped = Math.max(-1, Math.min(1, interpolated));
      this.pcmChunk[this.chunkOffset++] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;

      // 4. Once 800 samples (50ms) are gathered, transfer the ArrayBuffer to the main thread with zero copy.
      if (this.chunkOffset === CHUNK_SAMPLES) {
        const out = this.pcmChunk.slice();
        this.port.postMessage(out.buffer, [out.buffer]);
        this.chunkOffset = 0;
      }

      this.readPos += this.ratio;
    }

    // 5. Save unconsumed tail samples for the next process() call.
    const consumed = Math.floor(this.readPos);
    this.tail = Array.from(samples.slice(consumed));
    this.readPos -= consumed;

    return true;
  }
}

registerProcessor('pcm-audio-processor', PcmAudioProcessor);
