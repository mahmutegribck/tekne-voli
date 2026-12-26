// Göç akınlarının haritadaki yeri; yalnızca uzak görünümde yazılır.
import { camera } from '../core/entities.js';
import { migrationRuns } from '../game/calendar.js';
import { SPECIES_CONFIG } from '../game/config.js';
import { smooth01 } from '../game/geo.js';
import { ctx } from '../ui/dom.js';
import { drawFish } from './fish.js';

const RUN_RADIUS = 5500;

export function drawMigrationRuns(left, top, right, bottom) {
    const presence = 1 - smooth01((camera.zoom - 0.12) / 0.08);
    if (presence <= 0) return;
    const px = 1 / camera.zoom;
    const areas = new Map();
    for (const { species, area } of migrationRuns()) {
        if (!areas.has(area.key)) areas.set(area.key, { ...area, species: [] });
        areas.get(area.key).species.push(species);
    }
    ctx.save();
    ctx.globalAlpha = presence;
    ctx.textAlign = 'center';
    ctx.lineJoin = 'round';
    for (const { x, y, species } of areas.values()) {
        if (x + RUN_RADIUS < left || x - RUN_RADIUS > right || y + RUN_RADIUS < top || y - RUN_RADIUS > bottom) continue;
        const gradient = ctx.createRadialGradient(x, y, 0, x, y, RUN_RADIUS);
        gradient.addColorStop(0, 'rgba(253, 230, 138, .2)');
        gradient.addColorStop(1, 'rgba(253, 230, 138, 0)');
        ctx.fillStyle = gradient;
        ctx.beginPath();
        ctx.arc(x, y, RUN_RADIUS, 0, Math.PI * 2);
        ctx.fill();
        for (const [index, key] of species.entries()) {
            const row = y + index * 36 * px;
            ctx.save();
            ctx.translate(x, row - 15 * px);
            ctx.scale(2 * px, 2 * px);
            drawFish(ctx, key);
            ctx.restore();
            const text = `${SPECIES_CONFIG[key].name} akını`;
            ctx.font = `bold ${13 * px}px Inter, sans-serif`;
            ctx.strokeStyle = '#422006';
            ctx.lineWidth = 3 * px;
            ctx.strokeText(text, x, row + 6 * px);
            ctx.fillStyle = '#fde68a';
            ctx.fillText(text, x, row + 6 * px);
        }
    }
    ctx.restore();
}
