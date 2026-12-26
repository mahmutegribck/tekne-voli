// Boğaz akıntısının suda kayan izleri. Akıntının yolu ve hızı shared/player-rules.js içindeki currentAt ile aynıdır.
import { camera } from '../core/entities.js';
import { smooth01 } from '../game/geo.js';
import { playerRules } from '../game/rules.js';
import { ctx } from '../ui/dom.js';

const { path } = playerRules.config.current;
const LANES = Array.from({ length: 14 }, (_, i) => (i + 0.5) / 7 * 0.86 - 0.86);
const STEP = 260, CHUNK = 6;
const DASH = [150, 330, 70, 410];
const FLOW_SPEED = 70;

// Her iz kısa parçalara bölünür, yalnızca ekrandaki parçalar çizilir. start: kesik çizginin parçalar arasında sürmesi için.
function buildLane(lane, index) {
    const points = [];
    // Dirseklerde kırılmasın diye yol Catmull-Rom eğrisiyle yumuşatılır.
    for (let i = 0; i + 1 < path.length; i++) {
        const p = [path[Math.max(0, i - 1)], path[i], path[i + 1], path[Math.min(path.length - 1, i + 2)]];
        const steps = Math.ceil(Math.hypot(p[2].x - p[1].x, p[2].y - p[1].y) / STEP);
        for (let step = 0; step < steps; step++) {
            const t = step / steps;
            const curve = key => 0.5 * (2 * p[1][key] + (p[2][key] - p[0][key]) * t
                + (2 * p[0][key] - 5 * p[1][key] + 4 * p[2][key] - p[3][key]) * t * t
                + (3 * p[1][key] - p[0][key] - 3 * p[2][key] + p[3][key]) * t ** 3);
            points.push({ x: curve('x'), y: curve('y'), width: p[1].width + (p[2].width - p[1].width) * t });
        }
    }
    const shifted = points.map(({ x, y, width }, i) => {
        const a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)];
        const angle = Math.atan2(b.y - a.y, b.x - a.x), sway = Math.sin(i * 0.23 + lane * 9) * 60;
        return [x - Math.sin(angle) * (lane * width + sway), y + Math.cos(angle) * (lane * width + sway)];
    });
    const chunks = [];
    for (let i = 0, start = index * 593; i + 1 < shifted.length; i += CHUNK) {
        const part = shifted.slice(i, i + CHUNK + 1), line = new Path2D();
        part.forEach(([x, y], order) => order ? line.lineTo(x, y) : line.moveTo(x, y));
        const xs = part.map(point => point[0]), ys = part.map(point => point[1]);
        chunks.push({ line, start, left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) });
        for (let j = 1; j < part.length; j++) start += Math.hypot(part[j][0] - part[j - 1][0], part[j][1] - part[j - 1][1]);
    }
    return { chunks, strength: 1 - lane * lane };
}
const lanes = LANES.map(buildLane);

export function drawCurrent(left, top, right, bottom, time) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#d6f6ff';
    // Uzak görünümde de seçilsin diye izler ekranda belli bir kalınlığın altına inmez; araları açılır.
    const scale = Math.max(1, 0.3 / camera.zoom);
    ctx.lineWidth = Math.max(3.4, 1.2 / camera.zoom);
    ctx.setLineDash(DASH.map(length => length * scale));
    const alpha = 0.26 + 0.08 * smooth01(1 - camera.zoom / 0.3);
    for (const { chunks, strength } of lanes) {
        ctx.globalAlpha = alpha * (0.35 + 0.65 * strength);
        for (const chunk of chunks) {
            if (chunk.right < left || chunk.left > right || chunk.bottom < top || chunk.top > bottom) continue;
            ctx.lineDashOffset = chunk.start - time * FLOW_SPEED * (0.5 + 0.5 * strength) * scale;
            ctx.stroke(chunk.line);
        }
    }
    ctx.restore();
}
