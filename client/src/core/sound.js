import { createAudio } from '../audio.js';
import { boat } from './entities.js';
import { gameState, playerState } from './state.js';
import { playerRules } from '../game/rules.js';
import { getWeather, lastLightning, nightLevel, rainLevel, stormLevel } from '../game/calendar.js';
import { pullPace } from '../game/fishing.js';
import { isPaused } from '../game/update.js';
import { SERVICE_PORTS } from '../game/world.js';

const soundToggleBtn = document.getElementById('soundToggleBtn');
const volumeControls = document.getElementById('volumeControls');

// Liman uğultusunun duyulduğu en uzak mesafe.
const HARBOR_HUM_RANGE = 1100;
function harborNearness() {
    const distance = Math.min(...SERVICE_PORTS.map(port => Math.hypot(port.shoreX - boat.x, port.shoreY - boat.y)));
    return Math.max(0, 1 - distance / HARBOR_HUM_RANGE);
}

export const { ensureAudio, updateBoatSounds, updateAmbience, syncAudioState, sfx } = createAudio({
    button: soundToggleBtn,
    volumeControls,
    getEngineState: () => ({
        id: playerRules.installedEngine(playerState).id,
        // Makine önce gaza, sonra teknenin hızına uyar: kalkışta bağırır, süzülürken rölantiye iner.
        speedRatio: Math.max(0, Math.min(1, boat.throttle * 0.6 + boat.speed / Math.max(1, boat.maxSpeed) * 0.4)),
        // Hızlandırılmış seyirde, ücretli hızlı gidişte ve mazot bitince makine duyulmaz.
        audible: !isPaused() && playerState.fuel > 0 && !gameState.fastVoyage && gameState.voyageSpeed === 1
    }),
    getWinchState: () => {
        const running = gameState.phase === 'PULLING' && !gameState.haulPending && !isPaused();
        return { running, pace: running ? pullPace() : 0 };
    },
    getAmbience: () => {
        return {
            playing: gameState.mode === 'PLAYING',
            night: nightLevel(),
            rain: rainLevel(),
            wind: Number(getWeather().name === 'Rüzgarlı'),
            storm: stormLevel(),
            lightning: lastLightning(),
            gulls: gameState.gullsNearby,
            harbor: harborNearness()
        };
    }
});
