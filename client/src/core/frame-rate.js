// Kare hızı sınırı: normalde 60, pil tasarrufunda ve oyun duraklamışken 30 FPS.
import { FRAME_RATE_PREFERENCE, readPreference, writePreference } from '../storage.js';

const NORMAL_FPS = 60;
const SAVER_FPS = 30;
// Ekran yenilemesi hedeften biraz erken gelirse kare atlanmasın.
const EARLY_MS = 2;

const normalFpsBtn = document.getElementById('normalFpsBtn');
const saverFpsBtn = document.getElementById('saverFpsBtn');
let fps = readPreference(FRAME_RATE_PREFERENCE) === String(SAVER_FPS) ? SAVER_FPS : NORMAL_FPS;
let nextFrameAt = 0;
let frameMs = 1000 / fps;

// Sıradaki karenin zamanı geldiyse true döner. Hedef zaman üzerinden ilerlediği için
// 90 veya 144 Hz ekranlarda da ortalama hız sınırda kalır.
export function isFrameDue(ts, paused) {
    if (ts < nextFrameAt - EARLY_MS) return false;
    frameMs = 1000 / (paused ? SAVER_FPS : fps);
    nextFrameAt = Math.max(nextFrameAt + frameMs, ts);
    return true;
}

export const targetFrameMs = () => frameMs;

function renderButtons() {
    normalFpsBtn.setAttribute('aria-pressed', String(fps === NORMAL_FPS));
    saverFpsBtn.setAttribute('aria-pressed', String(fps === SAVER_FPS));
}
function chooseFrameRate(value) {
    fps = value;
    writePreference(FRAME_RATE_PREFERENCE, String(value));
    renderButtons();
}
normalFpsBtn.addEventListener('click', () => chooseFrameRate(NORMAL_FPS));
saverFpsBtn.addEventListener('click', () => chooseFrameRate(SAVER_FPS));
renderButtons();
