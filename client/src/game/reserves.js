// Avlanmanın yasak olduğu alanlar. Denetimi oturumun motoru yapar: shared/room-engine.js.
import areas from '../../../shared/fishing-reserves.json' with { type: 'json' };

export const FISHING_RESERVES = areas;
export const reserveRules = createReserveRules({ reefRules, areas });
