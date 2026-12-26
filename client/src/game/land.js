// Karadaki fenerler, köyler, yollar, tarlalar ve ağaçlar. Veriyi scripts/generate-land.cjs üretir.
import land from '../../../shared/land.json' with { type: 'json' };

export const LAND = land;
// Köylerin denize vuran ışığı, [x, y, yarıçap]; gece balıklar bu çemberden açığa çekilir (roomRules.leaveShoreLight).
export const SHORE_LIGHTS = land.towns.map(({ light }) => light);

export const inShoreLight = (x, y) => SHORE_LIGHTS.some(([lightX, lightY, radius]) => Math.hypot(x - lightX, y - lightY) < radius);
