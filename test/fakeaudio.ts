// A stand-in for the WebAudio a test drives (the Sampler, MYCELIUM_'s Music): nodes that connect to nothing, params
// that record their fades, a clock the test moves (`currentTime`). Nothing is heard: that is the sound lab's.

/** an AudioParam that records when it was sent toward 0 */
export class FakeParam {
  value = 0;
  fades: number[] = [];
  setValueAtTime(): void {}
  linearRampToValueAtTime(): void {}
  cancelScheduledValues(): void {}
  cancelAndHoldAtTime(): void {}
  setTargetAtTime(v: number, t: number): void {
    if (v === 0) this.fades.push(t);
  }
}

const node = () => ({ connect: <T>(n: T) => n, disconnect() {} });

/** a context; `amps` every gain made, in order (a Sampler's notes make one each) */
export function fakeAudio(): { ctx: BaseAudioContext & AudioContext; out: AudioNode; amps: FakeParam[] } {
  const amps: FakeParam[] = [];
  const ctx = {
    currentTime: 0,
    sampleRate: 1000,
    createBufferSource: () => ({ ...node(), buffer: null, playbackRate: new FakeParam(), start() {}, stop() {}, onended: null }),
    createBiquadFilter: () => ({ ...node(), type: '', Q: new FakeParam(), frequency: new FakeParam() }),
    createGain: () => {
      const gain = new FakeParam();
      amps.push(gain);
      return { ...node(), gain };
    },
    createStereoPanner: () => ({ ...node(), pan: new FakeParam() }),
    createConvolver: () => ({ ...node(), buffer: null }),
    createBuffer: (channels: number, length: number, sampleRate: number) => fakeBuffer(length / sampleRate, channels),
  };
  return { ctx: ctx as unknown as BaseAudioContext & AudioContext, out: node() as unknown as AudioNode, amps };
}

/** a recording `sec` long at 1 kHz, sound from its first sample */
export function fakeBuffer(sec: number, channels = 1): AudioBuffer {
  const data = Array.from({ length: channels }, () => new Float32Array(Math.ceil(sec * 1000)).fill(0.5));
  return {
    duration: sec,
    sampleRate: 1000,
    length: data[0]!.length,
    numberOfChannels: channels,
    getChannelData: (c: number) => data[c]!,
  } as unknown as AudioBuffer;
}
