// Fırtınadaki imdat çağrısı: duyurusu, yedeğe alma ve teslim. Çağrının yerini ve ödemeyi ortak kurallar belirler
// (shared/player-rules.js, distressCall).
import { boat } from '../core/entities.js';
import { canUseGameplayControls } from '../core/input.js';
import { sfx } from '../core/sound.js';
import { gameState, playerState } from '../core/state.js';
import { gameNow } from './calendar.js';
import { sendCommand } from './commands.js';
import { formatMarketTime } from './economy.js';
import { addFloatingText } from './fishing.js';
import { announce } from './notices.js';
import { isOpenAt } from './regions.js';
import { playerRules } from './rules.js';
import { cancelVoyage, planVoyage } from './voyage.js';
import { formatMiles, SERVICE_PORTS } from './world.js';
import { distressHud, towBtn } from '../ui/dom.js';

const { range } = playerRules.config.distress;
const formatPrice = value => `${value.toLocaleString('tr-TR')} TL`;
const distressText = document.getElementById('distressHudText');
const distressTime = document.getElementById('distressHudTime');
let announced = 0;
let lastTow = null;

export const getDistress = (now = gameNow()) => gameState.mode === 'PLAYING' ? playerRules.distressCall(playerState, now) : null;
const nearestPort = () => SERVICE_PORTS.filter(isOpenAt).reduce((best, port) =>
    Math.hypot(port.x - boat.x, port.y - boat.y) < Math.hypot(best.x - boat.x, best.y - boat.y) ? port : best);

export function resetDistress() {
    announced = 0;
    lastTow = playerState.tow;
}

export function updateDistress() {
    const now = gameNow(), call = getDistress(now), { tow } = playerState;
    if (call && call.id !== announced) {
        announced = call.id;
        sfx.distress();
        sfx.radio(1.5);
        announce('distress', () => getDistress()?.id === call.id ? `🆘 İmdat! Fırtınada sürüklenen bir tekne var · ${formatPrice(call.pay)}` : null,
            { color: '#fecaca', seconds: 5, urgent: true });
    }
    if (lastTow && !tow && lastTow.deadline <= now) {
        announce('towExpired', () => 'Süre doldu, tekneyi Kıyı Emniyeti devraldı', { color: '#fca5a5', urgent: true });
    }
    lastTow = tow;

    distressHud.classList.toggle('hidden', !call && !tow);
    if (call || tow) {
        const target = tow ? nearestPort() : call;
        const miles = formatMiles(Math.hypot(target.x - boat.x, target.y - boat.y), 1);
        const text = tow ? `🛟 Yedekte tekne → ${target.name} · ${miles}` : `🆘 İmdat çağrısı · ${miles} · ${formatPrice(call.pay)}`;
        if (distressText.textContent !== text) distressText.textContent = text;
        const left = (tow ?? call).deadline - now, time = formatMarketTime(left);
        if (distressTime.textContent !== time) distressTime.textContent = time;
        distressHud.dataset.late = String(left < 60_000);
    }

    const idle = gameState.phase === 'IDLE' && !gameState.fastVoyage;
    const deliver = tow && playerRules.portAt(boat.x, boat.y);
    const take = !tow && call && Math.hypot(call.x - boat.x, call.y - boat.y) <= range * 0.95;
    towBtn.classList.toggle('hidden', !idle || (!deliver && !take));
    const label = deliver ? `🛟 TEKNEYİ TESLİM ET (+${formatPrice(tow.pay)})` : '🛟 YEDEĞE AL';
    if (towBtn.textContent !== label) towBtn.textContent = label;
}

towBtn.addEventListener('click', async () => {
    if (!canUseGameplayControls() || gameState.phase !== 'IDLE') return;
    const delivering = Boolean(playerState.tow);
    const result = await sendCommand(delivering ? 'deliverTow' : 'takeTow', delivering ? {} : { id: getDistress()?.id });
    if (!result) return;
    if (result.error) return addFloatingText(boat.x, boat.y - 34, result.error, '#f87171');
    if (delivering) {
        lastTow = null;
        sfx.catch();
        addFloatingText(boat.x, boat.y - 34, `Tekne ve mürettebat güvende · +${formatPrice(result.payout)}`, '#6ee7b7', 4);
    } else {
        cancelVoyage();
        sfx.refuel();
        addFloatingText(boat.x, boat.y - 34, 'Halat bağlandı. En yakın iskeleye çek', '#fde68a', 4);
    }
});

distressHud.addEventListener('click', () => {
    if (!canUseGameplayControls()) return;
    if (gameState.phase !== 'IDLE') return addFloatingText(boat.x, boat.y - 34, 'Önce avı tamamla', '#fcd34d');
    if (playerState.tow) return void planVoyage(nearestPort());
    const call = getDistress();
    if (!call) return;
    // Rota teknenin üstünde değil, halat atılacak kadar yanında biter.
    const angle = Math.atan2(boat.y - call.y, boat.x - call.x), reach = range * 0.75;
    void planVoyage({ x: call.x + Math.cos(angle) * reach, y: call.y + Math.sin(angle) * reach });
});
