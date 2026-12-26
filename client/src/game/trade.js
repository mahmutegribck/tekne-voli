// Ambardaki balığın en kârlı alıcısı ve oraya gidiş.
import { boat } from '../core/entities.js';
import { playerState } from '../core/state.js';
import { gameNow } from './calendar.js';
import { getMarketOffer } from './economy.js';
import { isOpenAt } from './regions.js';
import { getFuelBurnPerSecond } from './upgrades.js';
import { getFastTravelDetails, planVoyage, startFastVoyage } from './voyage.js';
import { FUEL_PRICE_PER_LITER, MARKET_PORTS } from './world.js';

// Yol ücreti ve mazot düşülünce en çok kazandıran alıcı; ambar boşsa null. fee 0 ise alıcının yanındayız.
export function bestSale(now = gameNow()) {
    const fuelCost = getFuelBurnPerSecond(1) / boat.maxSpeed * FUEL_PRICE_PER_LITER;
    const offers = MARKET_PORTS.filter(isOpenAt).map(port => {
        const { total } = getMarketOffer(port, now).quote;
        const { distance, fee, arrivalRadius } = getFastTravelDetails(port);
        const here = distance <= arrivalRadius;
        return { port, total, here, fee: here ? 0 : fee, net: here ? total : total - fee - distance * fuelCost };
    });
    const best = offers.reduce((a, b) => b.net > a.net ? b : a);
    return best.total > 0 ? best : null;
}

// Hızlı gidişe para yetmiyorsa ücretsiz rota çizilir. İkisinde de varınca satış ekranı açılır (voyage.js, arriveVoyage).
export const sailToSale = ({ port, fee }) => playerState.score >= fee ? startFastVoyage(port) : planVoyage(port);
