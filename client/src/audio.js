import { playHorn } from './boat-horn.js';
import { createEngineSound } from './engine-sound.js';
import { SOUND_PREFERENCE, VOLUME_PREFERENCES, readPreference, writePreference } from './storage.js';
import { createWinchSound } from './winch-sound.js';

// Motor, ırgat, ortam ve efekt sesleri ile ses ayarları. AudioContext ilk dokunuşta açılır.
export function createAudio({ button, volumeControls, getEngineState, getWinchState, getAmbience }) {
    let audioCtx = null;
    let soundEnabled = readPreference(SOUND_PREFERENCE) !== 'false';
    const volumes = Object.fromEntries(Object.entries(VOLUME_PREFERENCES).map(([channel, key]) => [channel, readVolume(key)]));
    // Her kanalın bütün sesleri kendi düzey düğümünden geçer.
    const outputs = {};
    let setEngine = null;
    let setWinch = null;
    let enginePreviewUntil = 0;
    let noise = null;
    let ambience = null;
    let ambienceTimer = 0;
    function ensureAudio() {
        if (!soundEnabled) return;
        if (!audioCtx) {
            const AC = window.AudioContext || window.webkitAudioContext;
            if (AC) {
                audioCtx = new AC();
                for (const channel of Object.keys(volumes)) {
                    outputs[channel] = audioCtx.createGain();
                    outputs[channel].gain.value = volumeGain(channel);
                    outputs[channel].connect(audioCtx.destination);
                }
                buildAmbience();
                setEngine = createEngineSound(audioCtx, outputs.engine, noise);
                setWinch = createWinchSound(audioCtx, outputs.effects, noise);
            }
        }
        if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
    }

    function updateBoatSounds() {
        if (!soundEnabled || !setEngine) return;
        const state = getEngineState();
        setEngine(audioCtx.currentTime < enginePreviewUntil ? { ...state, speedRatio: 0.7, audible: true } : state);
        setWinch(getWinchState());
    }
    // Dalga, yağmur ve rüzgâr aynı gürültünün farklı süzgeçlerden geçmiş hâlidir.
    function buildAmbience() {
        noise = audioCtx.createBuffer(1, audioCtx.sampleRate * 4, audioCtx.sampleRate);
        const samples = noise.getChannelData(0);
        for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
        const source = audioCtx.createBufferSource();
        source.buffer = noise;
        source.loop = true;
        const layer = (type, frequency, q) => {
            const filter = audioCtx.createBiquadFilter();
            filter.type = type;
            filter.frequency.value = frequency;
            filter.Q.value = q;
            const swell = audioCtx.createGain();
            const gain = audioCtx.createGain();
            gain.gain.value = 0;
            source.connect(filter).connect(swell).connect(gain).connect(outputs.ambience);
            return { filter, swell, gain };
        };
        // Yavaş salınım, dalganın kabarıp çekilmesini ve rüzgârın uğultusunu verir.
        const sway = (parameter, frequency, depth) => {
            const oscillator = audioCtx.createOscillator();
            const amount = audioCtx.createGain();
            oscillator.frequency.value = frequency;
            amount.gain.value = depth;
            oscillator.connect(amount).connect(parameter);
            oscillator.start();
        };
        ambience = { sea: layer('lowpass', 430, 0.3), rain: layer('highpass', 2400, 0.3), wind: layer('bandpass', 420, 2.2), harbor: layer('bandpass', 520, 0.9) };
        sway(ambience.sea.swell.gain, 0.13, 0.45);
        sway(ambience.wind.filter.frequency, 0.21, 170);
        sway(ambience.wind.swell.gain, 0.34, 0.35);
        // Liman uğultusu: rıhtımdaki kalabalığın mırıltısı ve jeneratörün sürekli sesi.
        sway(ambience.harbor.swell.gain, 0.27, 0.3);
        const generator = audioCtx.createOscillator();
        const housing = audioCtx.createBiquadFilter();
        const generatorLevel = audioCtx.createGain();
        generator.type = 'sawtooth';
        generator.frequency.value = 100;
        housing.type = 'lowpass';
        housing.frequency.value = 320;
        generatorLevel.gain.value = 0.22;
        generator.connect(housing).connect(generatorLevel).connect(ambience.harbor.gain);
        generator.start();
        source.start();
    }

    function playGull() {
        const start = audioCtx.currentTime;
        const calls = 2 + Math.floor(Math.random() * 3), pitch = 0.85 + Math.random() * 0.35, volume = 0.012 + Math.random() * 0.018;
        for (let i = 0; i < calls; i++) {
            const at = start + i * 0.27;
            const oscillator = audioCtx.createOscillator();
            const gain = audioCtx.createGain();
            oscillator.type = 'triangle';
            oscillator.frequency.setValueAtTime(1050 * pitch, at);
            oscillator.frequency.linearRampToValueAtTime(1720 * pitch, at + 0.06);
            oscillator.frequency.exponentialRampToValueAtTime(920 * pitch, at + 0.23);
            gain.gain.setValueAtTime(0.0001, at);
            gain.gain.linearRampToValueAtTime(volume, at + 0.05);
            gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.24);
            oscillator.connect(gain).connect(outputs.ambience);
            oscillator.start(at);
            oscillator.stop(at + 0.25);
        }
    }

    function playNoise(fromFrequency, toFrequency, volume, attack, duration, channel = 'ambience') {
        const at = audioCtx.currentTime;
        const source = audioCtx.createBufferSource();
        const filter = audioCtx.createBiquadFilter();
        const gain = audioCtx.createGain();
        source.buffer = noise;
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(fromFrequency, at);
        filter.frequency.exponentialRampToValueAtTime(toFrequency, at + duration);
        gain.gain.setValueAtTime(0.0001, at);
        gain.gain.linearRampToValueAtTime(volume, at + attack);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
        source.connect(filter).connect(gain).connect(outputs[channel]);
        source.start(at);
        source.stop(at + duration + 0.1);
    }
    const playThunder = () => playNoise(190, 55, 0.28, 0.12, 2.8);

    // Rıhtımda direğe vuran halat ya da çekiç.
    function playClank() {
        const pitch = 0.8 + Math.random() * 0.5, volume = 0.008 + Math.random() * 0.01;
        for (const [tone, seconds] of [[1240, 0.35], [2110, 0.22], [3370, 0.12]]) playTone(tone * pitch, seconds, 'sine', volume, 'ambience');
    }

    // Telsiz: mandal açılır, parazitin içinde anlaşılmayan bir konuşma duyulur, mandal kapanır.
    let radioBusyUntil = 0;
    function playRadio(delay = 0) {
        // Askıdaki AudioContext'in saati durur; o sırada gelen çağrı sonradan topluca çalmasın.
        if (!soundEnabled || audioCtx?.state !== 'running' || audioCtx.currentTime + delay < radioBusyUntil) return;
        const start = audioCtx.currentTime + delay, syllables = 5 + Math.floor(Math.random() * 3);
        const speaker = audioCtx.createBiquadFilter();
        speaker.type = 'bandpass';
        speaker.frequency.value = 1500;
        speaker.Q.value = 0.9;
        speaker.connect(outputs.effects);

        const voice = audioCtx.createOscillator();
        const mouth = audioCtx.createBiquadFilter();
        const speech = audioCtx.createGain();
        voice.type = 'sawtooth';
        mouth.type = 'bandpass';
        mouth.Q.value = 3;
        speech.gain.setValueAtTime(0, start);
        let at = start + 0.14;
        for (let i = 0; i < syllables; i++) {
            const seconds = 0.09 + Math.random() * 0.09;
            voice.frequency.setValueAtTime(115 + Math.random() * 40, at);
            mouth.frequency.setValueAtTime(600 + Math.random() * 1300, at);
            speech.gain.setValueAtTime(0, at);
            speech.gain.linearRampToValueAtTime(0.16, at + 0.02);
            speech.gain.linearRampToValueAtTime(0, at + seconds);
            at += seconds + 0.03;
        }
        const end = at + 0.1;
        voice.connect(mouth).connect(speech).connect(speaker);
        voice.start(start);
        voice.stop(end);

        const hiss = audioCtx.createBufferSource();
        const squelch = audioCtx.createGain();
        hiss.buffer = noise;
        squelch.gain.setValueAtTime(0.13, start);
        squelch.gain.exponentialRampToValueAtTime(0.025, start + 0.1);
        squelch.gain.setValueAtTime(0.025, end - 0.08);
        squelch.gain.linearRampToValueAtTime(0.12, end - 0.05);
        squelch.gain.linearRampToValueAtTime(0, end);
        hiss.connect(squelch).connect(speaker);
        hiss.start(start);
        hiss.stop(end);
        radioBusyUntil = end;
    }

    const AMBIENCE_STEP = 0.25;
    // Gök gürültüsü şimşekten bu kadar sonra duyulur.
    const THUNDER_DELAY_MS = 1400;
    let heardLightning = null;
    function updateAmbience(dt) {
        ambienceTimer += dt;
        if (!soundEnabled || !ambience || ambienceTimer < AMBIENCE_STEP) return;
        ambienceTimer = 0;
        const { playing, night, rain, storm, wind, lightning, gulls, harbor } = getAmbience();
        const active = playing ? 1 : 0;
        const now = audioCtx.currentTime;
        const levels = { sea: 0.05 - night * 0.022 + storm * 0.045, rain: rain * 0.02 + storm * 0.028, wind: wind * 0.03 + storm * 0.07, harbor: harbor * (0.055 - night * 0.03) };
        for (const [name, level] of Object.entries(levels)) ambience[name].gain.gain.setTargetAtTime(active * level, now, active ? 1.2 : 0.05);
        if (!active) return;
        if (gulls && Math.random() < AMBIENCE_STEP * Math.min(0.3, 0.05 + gulls * 0.015)) playGull();
        if (Math.random() < AMBIENCE_STEP * harbor * (0.22 - night * 0.15)) playClank();
        if (lightning && lightning.age >= THUNDER_DELAY_MS && lightning.id !== heardLightning) {
            heardLightning = lightning.id;
            playThunder();
        }
    }

    function playTone(freq, dur, type = 'sine', vol = 0.08, channel = 'effects') {
        if (!soundEnabled || !audioCtx) return;
        try {
            const osc = audioCtx.createOscillator();
            const gain = audioCtx.createGain();
            osc.type = type;
            osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
            gain.gain.setValueAtTime(vol, audioCtx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);
            osc.connect(gain);
            gain.connect(outputs[channel]);
            osc.start();
            osc.stop(audioCtx.currentTime + dur);
        } catch (e) {}
    }
    const sfx = {
        deploy: () => playTone(260, 0.14, 'triangle', 0.08),
        close: () => { playTone(380, 0.12, 'sine', 0.08); setTimeout(() => playTone(520, 0.16, 'sine', 0.08), 80); },
        catch: () => { playTone(523, 0.12, 'triangle', 0.1); setTimeout(() => playTone(659, 0.12, 'triangle', 0.1), 90); setTimeout(() => playTone(784, 0.2, 'triangle', 0.1), 180); },
        escape: () => { playTone(220, 0.2, 'sawtooth', 0.06); setTimeout(() => playTone(165, 0.25, 'sawtooth', 0.06), 120); },
        bite: () => { playTone(130, 0.09, 'sawtooth', 0.05); setTimeout(() => playTone(78, 0.14, 'triangle', 0.08), 50); },
        achievement: () => [659, 784, 988, 1319].forEach((tone, i) => setTimeout(() => playTone(tone, 0.22, 'triangle', 0.08), i * 110)),
        crash: strength => {
            if (!soundEnabled || !audioCtx) return;
            playNoise(1400, 90, 0.35 + strength * 0.4, 0.01, 0.55, 'effects');
            playTone(68, 0.4, 'square', 0.06 + strength * 0.08);
            setTimeout(() => playTone(47, 0.5, 'sawtooth', 0.07), 90);
        },
        distress: () => [0, 1, 2].forEach(i => setTimeout(() => { playTone(880, 0.16, 'square', 0.035); setTimeout(() => playTone(660, 0.2, 'square', 0.035), 170); }, i * 480)),
        radio: playRadio,
        horn: (length, place) => { if (soundEnabled && audioCtx) playHorn(audioCtx, outputs.effects, length, place); },
        refuel: () => { playTone(440, 0.1, 'sine', 0.08); setTimeout(() => playTone(620, 0.15, 'sine', 0.09), 90); }
    };

    // Kulağın algısı doğrusal değildir; kare alma kaydırıcının alt yarısını da işe yarar kılar.
    function volumeGain(channel) {
        return (volumes[channel] / 100) ** 2;
    }
    // Tekne dururken motor, menüde ortam sesi duyulmaz; bırakılan düzey kısa bir örnekle duyurulur.
    const previews = {
        engine: () => { if (audioCtx) enginePreviewUntil = audioCtx.currentTime + 1.2; },
        ambience: () => { if (audioCtx) playNoise(600, 300, 0.12, 0.25, 0.9); },
        effects: () => sfx.refuel()
    };
    function showVolume(slider) {
        const text = `%${slider.value}`;
        slider.setAttribute('aria-valuetext', text);
        slider.parentElement.querySelector('output').textContent = text;
    }
    for (const slider of volumeControls.querySelectorAll('input')) {
        const channel = slider.name;
        slider.value = volumes[channel];
        showVolume(slider);
        slider.addEventListener('input', () => {
            volumes[channel] = Number(slider.value);
            showVolume(slider);
            if (audioCtx) outputs[channel].gain.setTargetAtTime(volumeGain(channel), audioCtx.currentTime, 0.03);
        });
        slider.addEventListener('change', () => {
            writePreference(VOLUME_PREFERENCES[channel], slider.value);
            ensureAudio();
            previews[channel]();
        });
    }

    function updateSoundButton() {
        volumeControls.disabled = !soundEnabled;
        button.textContent = soundEnabled ? '🔊 Ses Açık' : '🔇 Ses Kapalı';
        button.setAttribute('aria-pressed', String(soundEnabled));
    }
    button.addEventListener('click', () => {
        soundEnabled = !soundEnabled;
        writePreference(SOUND_PREFERENCE, String(soundEnabled));
        updateSoundButton();
        ensureAudio();
        syncAudioState();
    });
    updateSoundButton();

    // Ses kapalıyken ve arka planda ses motoru durur; işlemci ve pil harcamaz.
    function syncAudioState() {
        if (soundEnabled && !document.hidden) audioCtx?.resume().catch(() => {});
        else audioCtx?.suspend().catch(() => {});
    }

    return { ensureAudio, updateBoatSounds, updateAmbience, syncAudioState, sfx };
}

function readVolume(key) {
    const saved = readPreference(key);
    const volume = Number(saved);
    return saved !== null && volume >= 0 && volume <= 100 ? volume : 100;
}
