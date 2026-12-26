// Takılı makinenin sesi. Dört zamanlı dizelde her silindir iki devirde bir ateşler; ses bu sıklığın katlarından kurulur.
// idle, max: devir/dk. rough: silindirler arası düzensizlik. decay büyüdükçe ses boğuklaşır.
// clatter: yanma takırtısının düzeyi ve Hz'i. turbo: tam yolda ıslığın düzeyi ve Hz'i.
const PROFILES = {
    fiat: { cylinders: 4, idle: 700, max: 2300, rough: 0.55, decay: 0.8, clatter: [0.5, 1500], turbo: [0, 1000] },
    sole: { cylinders: 4, idle: 800, max: 2800, rough: 0.2, decay: 1.25, clatter: [0.2, 1100], turbo: [0, 1000] },
    yanmar: { cylinders: 4, idle: 850, max: 3700, rough: 0.12, decay: 0.7, clatter: [0.25, 2300], turbo: [0.05, 3400] },
    perkins: { cylinders: 6, idle: 600, max: 2100, rough: 0.35, decay: 1.4, clatter: [0.35, 800], turbo: [0, 1000] },
    'volvo-penta': { cylinders: 5, idle: 750, max: 3200, rough: 0.4, decay: 1, clatter: [0.2, 1800], turbo: [0.07, 2600] },
    cummins: { cylinders: 6, idle: 600, max: 2700, rough: 0.25, decay: 0.9, clatter: [0.6, 1000], turbo: [0.1, 1900] }
};
const HARMONICS = 72;
const FULL_LEVEL = 0.07;
// Bundan yavaş tekne duruyor sayılır.
const MIN_SPEED_RATIO = 0.02;

// Temel frekans tam bir çevrimdir (iki devir); ateşleme silindir sayısının katlarına düşer.
function createWave(audioCtx, { cylinders, rough, decay }) {
    const real = new Float32Array(HARMONICS + 1), imag = new Float32Array(HARMONICS + 1);
    for (let k = 1; k <= HARMONICS; k++) {
        const order = k / cylinders;
        const strength = (Number.isInteger(order) ? 1 : rough * Math.abs(Math.sin(k * 2.4))) / Math.max(1, order) ** decay;
        real[k] = strength * Math.cos(k * k);
        imag[k] = strength * Math.sin(k * k);
    }
    return audioCtx.createPeriodicWave(real, imag);
}

export function createEngineSound(audioCtx, output, noise) {
    const node = (type, value) => {
        const gain = audioCtx.createGain();
        gain.gain.value = value;
        return type.connect(gain);
    };
    const master = audioCtx.createGain();
    master.gain.value = 0;
    master.connect(output);

    const cycle = audioCtx.createOscillator();
    const muffler = audioCtx.createBiquadFilter();
    muffler.type = 'lowpass';
    cycle.connect(muffler).connect(master);

    // Takırtı, her ateşlemede açılıp kapanan gürültüdür.
    const hiss = audioCtx.createBufferSource();
    hiss.buffer = noise;
    hiss.loop = true;
    const knock = audioCtx.createBiquadFilter();
    knock.type = 'bandpass';
    const clatter = node(hiss.connect(knock), 0);
    clatter.connect(master);
    const firing = audioCtx.createOscillator();
    firing.type = 'sawtooth';
    const pulse = node(firing, 0);
    pulse.connect(clatter.gain);

    const whistle = audioCtx.createOscillator();
    const turbo = node(whistle, 0);
    turbo.connect(master);
    for (const source of [cycle, hiss, firing, whistle]) source.start();

    let engine = null, profile = null;
    // speedRatio: gazdan ve hızdan bulunan yol oranı, 0-1. audible false ise ses kısılıp susar.
    return ({ id, speedRatio, audible }) => {
        const now = audioCtx.currentTime;
        if (id !== engine) {
            engine = id;
            profile = PROFILES[id];
            cycle.setPeriodicWave(createWave(audioCtx, profile));
            knock.frequency.value = profile.clatter[1];
        }
        const running = audible && speedRatio > MIN_SPEED_RATIO;
        master.gain.setTargetAtTime(running ? FULL_LEVEL * (0.4 + 0.6 * speedRatio) : 0, now, running ? 0.12 : 0.2);
        const rpm = profile.idle + (profile.max - profile.idle) * speedRatio;
        // Ağır volan devri gecikmeli değiştirir.
        const spin = (parameter, value) => parameter.setTargetAtTime(value, now, 0.3);
        spin(cycle.frequency, rpm / 120);
        spin(firing.frequency, rpm / 120 * profile.cylinders);
        spin(muffler.frequency, 450 + 1500 * speedRatio);
        // Takırtı rölantide belirgindir, yol aldıkça egzoz sesi onu bastırır.
        const knocking = profile.clatter[0] * (1 - 0.4 * speedRatio);
        spin(clatter.gain, knocking);
        spin(pulse.gain, knocking);
        spin(whistle.frequency, profile.turbo[1] * (0.45 + 0.55 * speedRatio));
        spin(turbo.gain, profile.turbo[0] * speedRatio ** 2);
    };
}
