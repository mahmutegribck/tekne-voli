// Balık mezadının gösterimi. Mezadı oturum yürütür: shared/auction-rules.js.
import { fishCargo } from '../core/entities.js';
import { playerState } from '../core/state.js';
import { getServicePort } from './geo.js';
import { auctionRules, playerRules } from './rules.js';
import { MARKET_PORTS } from './world.js';

export const AUCTION = playerRules.config.auction;

export const getAuctionPort = auction => MARKET_PORTS.find(port => port.key === auction.port);
export const bidProblem = (auction, amount) => auctionRules.bidProblem(playerState, auction, amount);
// Balığın şu an bütün alıcılar arasındaki en iyi fiyatı; ne kadar teklif vermeye değeceğini gösterir.
export const getResaleValue = ({ species, quantity, freshness }, now) => playerRules.orderPayout({ species, quantity, bonus: 0 }, now, freshness, playerState.openLevel);

// Mezat açılamıyorsa nedeni, açılabiliyorsa null.
export function sellProblem() {
    if (playerState.auctionLot) return 'Balığın mezatta. Bitince yeni bir mezat açabilirsin.';
    if (getServicePort()?.type !== 'market') return 'Mezat açmak için bir balık alıcısının iskelesine yanaş. Tekliflere her yerden katılabilirsin.';
    return Object.values(fishCargo).some(Boolean) ? null : 'Teknede satılacak balık yok.';
}

// Seçilen balığın piyasa değeri ve açılış fiyatı.
export function getOpening(species, quantity, opening, now) {
    const value = auctionRules.lotValue(playerState, getServicePort().key, species, quantity, now);
    return { value, price: auctionRules.roundUp(value * opening) };
}
