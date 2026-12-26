// Av sonucunun altındaki satış düğmesi: ambarın değeri ve en kârlı alıcıya gidiş.
import { canUseGameplayControls } from '../core/input.js';
import { gameState, playerState } from '../core/state.js';
import { gameNow } from '../game/calendar.js';
import { bestSale, sailToSale } from '../game/trade.js';
import { catchReport } from './dom.js';
import { openPortShop } from './ports.js';

const catchSale = document.getElementById('catchSale');
const catchSaleValue = document.getElementById('catchSaleValue');
const catchSaleBtn = document.getElementById('catchSaleBtn');
const formatPrice = value => `${value.toLocaleString('tr-TR')} TL`;

// Tekne yol aldıkça ücret, zamanla fiyat değişir; kart açıkken saniyede bir yenilenir.
export function renderCatchSale(now = gameNow()) {
    if (catchReport.classList.contains('hidden')) return;
    const sale = bestSale(now);
    catchSale.hidden = !sale;
    if (!sale) return;
    const { port, total, here, fee } = sale;
    const travel = here ? '' : playerState.score >= fee ? ` · yol ${formatPrice(fee)}` : ' · ücretsiz rota';
    catchSaleValue.textContent = `Ambardaki balık ≈ ${formatPrice(total)}${travel}`;
    catchSaleBtn.textContent = `Sat: ${port.name}`;
}

catchSaleBtn.addEventListener('click', () => {
    if (!canUseGameplayControls() || gameState.phase !== 'IDLE') return;
    const sale = bestSale();
    if (!sale) return;
    catchReport.classList.add('hidden');
    if (sale.here) openPortShop(sale.port);
    else void sailToSale(sale);
});
