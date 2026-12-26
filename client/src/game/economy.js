// Pazar fiyatlarının ve ambarın gösterimi. Satışı oturum hesaplar.
import { cargoFreshness, fishCargo } from '../core/entities.js';
import { playerState } from '../core/state.js';
import { gameNow } from './calendar.js';
import { SPECIES_CONFIG } from './config.js';
import { playerRules } from './rules.js';

// Oturum yanıtları arasında tazeliği ve buz süresini ilerletir.
export const advanceCargoClock = (now = gameNow()) => playerRules.advanceCargo(playerState, now);
export const getMarketPrices = (port, now) => playerRules.marketPrices(port.key, now);

function getMarketQuote(prices) {
    const rows = Object.entries(SPECIES_CONFIG).map(([species, info], index) => {
        const basePrice = prices[index];
        return {
            species,
            name: info.name,
            unit: info.unit,
            quantity: fishCargo[species],
            freshness: cargoFreshness[species],
            basePrice,
            price: fishCargo[species] ? Math.round(basePrice * cargoFreshness[species]) : basePrice
        };
    });
    const total = rows.reduce((sum, row) => sum + row.quantity * row.price, 0);
    const freshTotal = rows.reduce((sum, row) => sum + row.quantity * row.basePrice, 0);
    return { rows, total, freshTotal };
}

export function freshnessImpactText(quote) {
    if (!quote.freshTotal) return '';
    const loss = Math.max(0, quote.freshTotal - quote.total);
    if (!loss) return 'Tazelik kaynaklı düşüş yok';
    const percent = (loss / quote.freshTotal * 100).toLocaleString('tr-TR', { maximumFractionDigits: 1 });
    return `Tazelik nedeniyle %${percent} düşüş · −${loss.toLocaleString('tr-TR')} TL`;
}

export function getMarketOffer(port, now) {
    const { prices, promotionEnd } = getMarketPrices(port, now);
    return { port, quote: getMarketQuote(prices), promotionEnd };
}

export function formatMarketTime(ms) {
    const seconds = Math.max(0, Math.ceil(ms / 1000));
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

export const getCoopOrders = now => playerRules.coopOrders(playerState, now)
    .map(order => ({ ...order, name: SPECIES_CONFIG[order.species].name, unit: SPECIES_CONFIG[order.species].unit }));
