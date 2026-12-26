// Her tekne boyunun kendi düdüğü: küçük tekne tiz ve kısa, büyük gemi pes ve uzun öter.
// notes: birlikte çalan borular (Hz). blasts: ardışık ötüşlerin süresi (sn). cutoff: borunun parlaklığı (Hz).
const HORNS = {
    8: { notes: [587], blasts: [0.35], cutoff: 3200 },
    9: { notes: [494], blasts: [0.18, 0.35], cutoff: 3000 },
    10: { notes: [440, 554], blasts: [0.5], cutoff: 2800 },
    11: { notes: [392, 466], blasts: [0.22, 0.5], cutoff: 2500 },
    12: { notes: [349, 440], blasts: [0.85], cutoff: 2300 },
    13: { notes: [294, 370], blasts: [0.25, 0.25, 0.5], cutoff: 2000 },
    14: { notes: [262, 330, 392], blasts: [0.9], cutoff: 1900 },
    15: { notes: [220, 277], blasts: [0.35, 0.9], cutoff: 1700 },
    16: { notes: [175, 220, 262], blasts: [1.2], cutoff: 1500 },
    17: { notes: [196, 247, 311], blasts: [0.3, 1], cutoff: 1700 },
    18: { notes: [131, 165, 196], blasts: [1.6], cutoff: 1200 }
};
const LEVEL = 0.2;
const GAP_SECONDS = 0.12;
const RELEASE_SECONDS = 0.18;

// loudness: 1 yanı başında, 0 duyulmaz; uzaktaki düdük kısılır ve boğuklaşır. pan: -1 sol, 1 sağ.
export function playHorn(audioCtx, output, length, { loudness = 1, pan = 0 } = {}) {
    const { notes, blasts, cutoff } = HORNS[length];
    const filter = audioCtx.createBiquadFilter();
    const envelope = audioCtx.createGain();
    const side = audioCtx.createStereoPanner();
    filter.type = 'lowpass';
    filter.frequency.value = cutoff * (0.35 + 0.65 * loudness);
    side.pan.value = pan;
    filter.connect(envelope).connect(side).connect(output);

    const start = audioCtx.currentTime + 0.01, peak = LEVEL * loudness;
    let at = start;
    envelope.gain.setValueAtTime(0, start);
    for (const seconds of blasts) {
        envelope.gain.setValueAtTime(0, at);
        envelope.gain.linearRampToValueAtTime(peak, at + 0.05);
        envelope.gain.setValueAtTime(peak, at + seconds);
        envelope.gain.linearRampToValueAtTime(0, at + seconds + RELEASE_SECONDS);
        at += seconds + RELEASE_SECONDS + GAP_SECONDS;
    }
    for (const note of notes) {
        // Hafif akortsuz iki ses, havalı borunun titreşimini verir.
        for (const detune of [-5, 6]) {
            const pipe = audioCtx.createOscillator();
            const share = audioCtx.createGain();
            pipe.type = 'sawtooth';
            pipe.detune.value = detune;
            // Hava basıncı dolana kadar ses biraz pestir.
            pipe.frequency.setValueAtTime(note * 0.94, start);
            pipe.frequency.exponentialRampToValueAtTime(note, start + 0.09);
            share.gain.value = 0.5 / notes.length;
            pipe.connect(share).connect(filter);
            pipe.start(start);
            pipe.stop(at);
        }
    }
}
