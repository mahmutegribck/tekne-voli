// Limanların süreli siparişlerinin gösterimi. Kabul ve teslimi oturum yapar.
import { fishCargo } from '../core/entities.js';
import { playerState } from '../core/state.js';
import { gameNow } from './calendar.js';
import { SPECIES_CONFIG } from './config.js';
import { getServicePort } from './geo.js';
import { playerRules } from './rules.js';
import { formatFishAmount } from './upgrades.js';
import { SERVICE_PORTS } from './world.js';

export const { MAX_ACTIVE_ORDERS, orderSlot, orderSlotEnd } = playerRules;
export const getOrderPayout = (order, now, freshness) => playerRules.orderPayout(order, now, freshness, playerState.openLevel);
export const getOrderPort = order => SERVICE_PORTS.find(port => port.key === order.port);
export const describeOrder = ({ species, quantity }) =>
    `${formatFishAmount(species, quantity)} ${SPECIES_CONFIG[species].name.toLocaleLowerCase('tr-TR')}`;
export const getOffers = (now = gameNow()) => playerRules.orderOffers(playerState, now);
export const canAccept = (offer, now = gameNow()) => playerRules.canAcceptOrder(playerState, offer, now);

export function getDeliveryStatus(order) {
    if (getServicePort()?.key !== order.port) return 'away';
    return fishCargo[order.species] >= order.quantity ? 'ready' : 'short';
}
