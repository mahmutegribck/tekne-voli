import { centerOnBoat, updateReturnBoatButton } from '../core/camera.js';
import { boat } from '../core/entities.js';
import { resetJoystick } from '../core/input.js';
import { ensureAudio, sfx } from '../core/sound.js';
import { gameState, playerState } from '../core/state.js';
import { sendCommand } from './commands.js';
import { RESCUE_FUEL_LITERS } from './config.js';
import { addFloatingText, resetNet } from './fishing.js';
import { isNearDock } from './geo.js';
import { playerRules } from './rules.js';
import { cancelVoyage } from './voyage.js';
import { SERVICE_PORTS } from './world.js';
import { refuelBtn, rescueBtn } from '../ui/dom.js';
import { updateUIState } from '../ui/hud.js';

export const getRescueQuote = () => playerRules.rescueQuote(boat.x, boat.y, playerState.openLevel);
const formatPrice = value => `${value.toLocaleString('tr-TR')} TL`;

async function callRescueBoat() {
    ensureAudio();
    if (gameState.isTowing || playerState.fuel > 0 || gameState.mode !== 'PLAYING') return;
    if (gameState.phase === 'DEPLOYING' || gameState.phase === 'PULLING') {
        resetNet();
        gameState.phase = 'IDLE';
        updateUIState();
    }
    cancelVoyage();
    resetJoystick();
    const result = await sendCommand('rescue');
    if (!result) return;
    if (result.error) return addFloatingText(boat.x, boat.y - 34, result.error, '#f87171');
    centerOnBoat();
    updateReturnBoatButton();
    sfx.refuel();
    const { name } = SERVICE_PORTS.find(port => port.key === result.port);
    const text = result.emergency ? `${name}: ${RESCUE_FUEL_LITERS} L acil mazot verildi.` : `${name} konumuna ulaşıldı.`;
    addFloatingText(boat.x, boat.y - 34, `${text} Yardımcı: ${formatPrice(result.paid)}`, '#fdba74');
}
rescueBtn.addEventListener('click', callRescueBoat);

refuelBtn.addEventListener('click', async () => {
    ensureAudio();
    if (gameState.mode !== 'PLAYING' || gameState.phase !== 'IDLE' || gameState.isTowing || !isNearDock()) return;
    const result = await sendCommand('refuel');
    if (!result) return;
    if (result.error) return addFloatingText(boat.x, boat.y - 34, result.error, '#fcd34d');
    sfx.refuel();
    addFloatingText(boat.x, boat.y - 34, result.full ? `Depo doldu! (-${formatPrice(result.cost)})`
        : `+${result.liters.toFixed(1)} L alındı (-${formatPrice(result.cost)})`, '#fdba74');
});
