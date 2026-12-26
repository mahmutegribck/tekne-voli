// Dokunmatik cihazda oyun yalnızca yatay oynanır.
import { resetJoystick } from '../core/input.js';
import { gameView } from './dom.js';

const rotateDialog = document.getElementById('rotateDialog');
const rotateBtn = document.getElementById('rotateBtn');
const touchPortrait = matchMedia('(orientation: portrait) and (pointer: coarse)');
let landscapeRequest;

// Tarayıcı yönü yalnızca tam ekranda ve bir dokunuşun ardından kilitler; iPhone hiç kilitlemez.
export function preferLandscape() {
    if (!matchMedia('(pointer: coarse)').matches || !screen.orientation?.lock || landscapeRequest) return;
    const root = document.documentElement;
    const fullscreen = !document.fullscreenElement && root.requestFullscreen
        ? root.requestFullscreen().catch(() => {})
        : Promise.resolve();
    landscapeRequest = fullscreen.then(() => screen.orientation.lock('landscape'))
        .catch(() => {})
        .finally(() => { landscapeRequest = null; });
}

// Oyun açıkken cihaz dik tutulursa ekranı kapatır, yatay olunca kaldırır. Menü dik de kullanılabilir.
export function updateRotateDialog() {
    const blocked = touchPortrait.matches && !gameView.inert;
    if (blocked === rotateDialog.open) return;
    if (!blocked) return rotateDialog.close();
    resetJoystick();
    rotateDialog.showModal();
}

rotateBtn.hidden = !screen.orientation?.lock;
rotateBtn.addEventListener('click', preferLandscape);
touchPortrait.addEventListener('change', updateRotateDialog);
// Geri tuşu ya da Esc kapatırsa ekran hâlâ dikken yeniden açılır.
rotateDialog.addEventListener('close', updateRotateDialog);
