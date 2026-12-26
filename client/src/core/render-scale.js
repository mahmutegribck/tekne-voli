// Sahne çözünürlüğü: ölçülen kare süresine göre 1,25x ile 2x arasında kademeli değişir.
// Üst sınır bilerek 2x'tir; 3x, piksel sayısını 2,25 katına çıkarır ve cihazı ısıtır.
const MIN_SCALE = 1.25;
const MAX_SCALE = 2;
const SCALE_STEP = 0.25;

const WINDOW_MS = 1000;
// Daha uzun aralık yavaşlık değil, duraklamadır (sekme değişimi, sistem penceresi).
const PAUSE_MS = 500;
const SLOW_RATIO = 1.3;
const FAST_RATIO = 1.1;
const SLOW_WINDOWS = 2;
// Yükseltme bir denemedir. Kısa sürede geri düşülürse sonraki deneme iki kat geç yapılır.
const FIRST_RAISE_WINDOWS = 10;
const MAX_RAISE_WINDOWS = 320;

export function createRenderScale() {
    let limit = MAX_SCALE;
    let lastTs = null;
    let elapsed = 0, frames = 0;
    let slowWindows = 0, fastWindows = 0;
    let raiseWindows = FIRST_RAISE_WINDOWS;
    let windowsSinceRaise = Infinity;

    function restartWindow() {
        elapsed = frames = 0;
    }

    return {
        // Ekranın kendi yoğunluğu aşılmaz; 1x ekranda sahne 1x çizilir.
        get: deviceRatio => Math.min(deviceRatio, limit),

        // Sahne çizilmiyorken ölçümü keser.
        pause() {
            lastTs = null;
            restartWindow();
        },

        // Her çizilen karede çağrılır; ölçek değiştiyse true döner.
        measure(ts, targetMs, deviceRatio) {
            const interval = lastTs === null ? 0 : ts - lastTs;
            lastTs = ts;
            if (interval <= 0) return false;
            if (interval > PAUSE_MS) {
                restartWindow();
                return false;
            }
            elapsed += interval;
            frames++;
            if (elapsed < WINDOW_MS) return false;

            const ratio = elapsed / frames / targetMs;
            restartWindow();
            windowsSinceRaise++;
            slowWindows = ratio > SLOW_RATIO ? slowWindows + 1 : 0;
            fastWindows = ratio < FAST_RATIO ? fastWindows + 1 : 0;

            const ceiling = Math.min(deviceRatio, MAX_SCALE);
            const current = Math.min(limit, ceiling);
            if (slowWindows >= SLOW_WINDOWS && current > MIN_SCALE) {
                if (windowsSinceRaise <= FIRST_RAISE_WINDOWS) raiseWindows = Math.min(MAX_RAISE_WINDOWS, raiseWindows * 2);
                limit = Math.max(MIN_SCALE, current - SCALE_STEP);
            } else if (fastWindows >= raiseWindows && current < ceiling) {
                limit = Math.min(MAX_SCALE, current + SCALE_STEP);
                windowsSinceRaise = 0;
            } else {
                return false;
            }
            slowWindows = fastWindows = 0;
            return true;
        }
    };
}

export const renderScale = createRenderScale();
