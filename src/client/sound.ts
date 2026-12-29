// Short pulse sweeps and sample-and-hold noise at a deliberately low sample rate.
const rate = 16000;
const effects = {
  boost: [180, 115, 860, .22],
  dodge: [115, 940, 210, .16],
  refill: [155, 610, 1820, 0],
  fire: [155, 330, 56, .38],
  hit: [200, 205, 42, .75],
  down: [350, 335, 38, .52],
  start: [210, 320, 1120, .05],
  win: [370, 440, 1560, .04],
  loss: [390, 340, 75, .13],
  draw: [240, 195, 185, .1],
} as const;
export type Effect = keyof typeof effects;

export function synthesize(effect: Effect) {
  const [ms, from, to, noise] = effects[effect];
  const samples = new Float32Array(rate * ms / 1000);
  let phase = 0, hiss = 0;
  let frequency: number = from;
  for (let i = 0; i < samples.length; i++) {
    const t = i / (samples.length - 1);
    if (i % 160 === 0) frequency = from * (to / from) ** t;
    if (i % 4 === 0) hiss = Math.random() * 2 - 1;
    phase = (phase + frequency / rate) % 1;
    const pulse = phase < .25 ? 1 : -1 / 3;
    const envelope = Math.min(1, i / 48) * (1 - t);
    samples[i] = envelope * (pulse * (1 - noise) + hiss * noise);
  }
  return samples;
}

export function setupSound(button: HTMLButtonElement) {
  let context: AudioContext | undefined;
  let master: GainNode | undefined;
  const buffers = new Map<Effect, AudioBuffer>();
  let muted = false;
  try { muted = localStorage.getItem("tanks-muted") === "true"; } catch { /* Storage is optional. */ }

  function unlock() {
    if (muted || button.disabled) return;
    try {
      if (!context) {
        context = new AudioContext();
        master = context.createGain();
        master.gain.value = .2;
        master.connect(context.destination);
      }
      if (context.state !== "running") void context.resume().catch(() => {});
    } catch {
      button.disabled = true;
      button.textContent = "No audio";
    }
  }

  function play(effect: Effect, volume = 1, delay = 0) {
    if (muted || document.hidden || !master || context?.state !== "running") return;
    let buffer = buffers.get(effect);
    if (!buffer) {
      const samples = synthesize(effect);
      buffer = context.createBuffer(1, samples.length, rate);
      buffer.copyToChannel(samples, 0);
      buffers.set(effect, buffer);
    }
    const source = context.createBufferSource();
    source.buffer = buffer;
    const gain = context.createGain();
    gain.gain.value = volume;
    source.connect(gain).connect(master);
    source.start(context.currentTime + delay);
  }

  function paint() {
    button.textContent = muted ? "Sound off" : "Sound on";
    button.setAttribute("aria-pressed", String(!muted));
  }
  paint();
  button.onclick = () => {
    button.blur();
    muted = !muted;
    if (muted) window.speechSynthesis?.cancel();
    paint();
    try { localStorage.setItem("tanks-muted", String(muted)); } catch { /* Session only. */ }
    unlock();
    if (master) master.gain.value = muted ? 0 : .2;
    if (!muted) play("refill", .6);
  };
  window.addEventListener("pointerdown", unlock);
  window.addEventListener("keydown", event => {
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.code === "KeyM") button.click();
    else unlock();
  });
  function speakHit(name: string, lethal: boolean) {
    if (muted || document.hidden || !window.speechSynthesis) return;
    const speech = new SpeechSynthesisUtterance((lethal ? "Eliminated " : "Hit ") + name);
    speech.rate = 1.25;
    speech.volume = .7;
    speechSynthesis.cancel();
    speechSynthesis.speak(speech);
  }
  return { play, speakHit };
}
