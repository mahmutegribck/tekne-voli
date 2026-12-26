import { boat } from '../core/entities.js';
import { gameState, playerState } from '../core/state.js';
import { nightLevel } from './calendar.js';
import { inShoreLight } from './land.js';
import { addFloatingText } from './fishing.js';
import { announce } from './notices.js';
import { lampBtn } from '../ui/dom.js';
import { updateHud } from '../ui/hud.js';

// Bu düzeyin altında ortam aydınlıktır; fener düğmesi gizlenir.
export const LAMP_MIN_NIGHT = 0.05;
let wasNight = false;
let scareWarned = false;
let wasInShoreLight = false;

export function toggleLamp() {
    if (gameState.mode !== 'PLAYING' || nightLevel() <= LAMP_MIN_NIGHT) return;
    gameState.lampOn = !gameState.lampOn;
    scareWarned = false;
    addFloatingText(boat.x, boat.y - 34, gameState.lampOn ? 'Fener açık: önünü görürsün' : 'Fener kapalı: balığa sessizce yaklaş', '#fde68a');
    updateHud();
}
lampBtn.addEventListener('click', toggleLamp);

export function updateLamp() {
    const night = nightLevel();
    const isNight = night > LAMP_MIN_NIGHT;
    if (isNight && !wasNight) {
        announce('night', () => nightLevel() > LAMP_MIN_NIGHT ? 'Hava karanlık · Fener ışığı balığı kaçırır' : null, { color: '#fde68a', lesson: true });
    }
    if (!isNight) gameState.lampOn = false;
    wasNight = isNight;
    const inLight = night > 0.5 && inShoreLight(boat.x, boat.y);
    if (inLight && !wasInShoreLight) {
        announce('shoreLight', () => inShoreLight(boat.x, boat.y) ? 'Köyün ışıkları suya vuruyor · Balık açığa çekildi' : null, { color: '#fde68a', lesson: true });
    }
    wasInShoreLight = inLight;
    // Kırmızı ışık balığı az ürkütür; uyarıya gerek kalmaz.
    if (!gameState.lampOn || scareWarned || night < 0.3 || playerState.lampLevel >= roomRules.lampRedLevel) return;
    const beam = { position: [boat.x, boat.y], angle: boat.angle };
    if (gameState.fishes.some(f => !f.caught && !f.trapped && f.motionVisible !== false && roomRules.inLampBeam(beam, f.x, f.y))) {
        scareWarned = true;
        announce('lampScare', () => gameState.lampOn ? 'Balıklar ışıktan kaçıyor! Feneri kapat' : null, { color: '#fca5a5', urgent: true, lesson: true });
    }
}
