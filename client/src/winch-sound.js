// Ağ toplanırken çalışan ırgat: hidrolik motorun uğultusu ve tırnağın dişlilerde tıkırtısı.
const LEVEL = 0.09;

export function createWinchSound(audioCtx, output, noise) {
    const gain = value => {
        const node = audioCtx.createGain();
        node.gain.value = value;
        return node;
    };
    const filter = (type, frequency, q) => {
        const node = audioCtx.createBiquadFilter();
        node.type = type;
        node.frequency.value = frequency;
        node.Q.value = q;
        return node;
    };
    const master = gain(0);
    master.connect(output);

    const motor = audioCtx.createOscillator();
    motor.type = 'sawtooth';
    motor.connect(filter('lowpass', 700, 1)).connect(gain(0.45)).connect(master);
    const whine = audioCtx.createOscillator();
    whine.connect(gain(0.1)).connect(master);

    // Tıkırtı, testere dişi dalganın yalnızca en tepesinde açılan gürültüdür.
    const hiss = audioCtx.createBufferSource();
    hiss.buffer = noise;
    hiss.loop = true;
    const clicks = gain(0);
    hiss.connect(filter('bandpass', 1900, 1.5)).connect(clicks).connect(master);
    const pawl = audioCtx.createOscillator();
    pawl.type = 'sawtooth';
    const shape = audioCtx.createWaveShaper();
    shape.curve = Float32Array.from({ length: 257 }, (_, i) => Math.max(0, (i - 192) / 64) ** 2 * 2.5);
    pawl.connect(shape).connect(clicks.gain);
    for (const source of [motor, whine, hiss, pawl]) source.start();

    // pace: boş ağa göre toplama hızı, 0-1. Dolu ağda ırgat yavaşlar ve pesleşir.
    return ({ running, pace }) => {
        const now = audioCtx.currentTime;
        master.gain.setTargetAtTime(running ? LEVEL : 0, now, running ? 0.12 : 0.06);
        if (!running) return;
        const spin = (parameter, value) => parameter.setTargetAtTime(value, now, 0.25);
        spin(motor.frequency, 60 + 45 * pace);
        spin(whine.frequency, 380 + 340 * pace);
        spin(pawl.frequency, 4 + 7 * pace);
    };
}
