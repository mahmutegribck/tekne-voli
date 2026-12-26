// Su yüzüne yakın taşlar ve mercan başları: yerleri ve teknenin gövdesiyle teması. Veriyi scripts/generate-rocks.cjs üretir.
import groups from '../../../shared/rocks.json' with { type: 'json' };
import { BOAT_HULL_HALF_WIDTH, BOAT_HULL_LENGTH, LOCAL_BOAT_SCALE } from './config.js';

export const ROCK_GROUPS = groups;
export const ROCKS = groups.flatMap(({ kind, rocks }) => rocks.map(([x, y, radius]) => ({ x, y, radius, kind })));

const CELL = 1000;
const cells = new Map();
const cellKey = (column, row) => row * 1000 + column;
for (const rock of ROCKS) {
    const key = cellKey(Math.floor(rock.x / CELL), Math.floor(rock.y / CELL));
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(rock);
}

export function rocksIn(left, top, right, bottom) {
    const found = [];
    for (let row = Math.floor(top / CELL); row <= Math.floor(bottom / CELL); row++) {
        for (let column = Math.floor(left / CELL); column <= Math.floor(right / CELL); column++) {
            for (const rock of cells.get(cellKey(column, row)) ?? []) {
                if (rock.x >= left && rock.x <= right && rock.y >= top && rock.y <= bottom) found.push(rock);
            }
        }
    }
    return found;
}

// (x, y) noktasının a-b doğru parçasına en yakın yeri.
function nearestOnSegment(x, y, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay, length = dx * dx + dy * dy;
    const t = length ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / length)) : 0;
    return [ax + dx * t, ay + dy * t];
}

const MAX_REACH = 220; // en uzun gövdenin yarısı ve en büyük taş

// Gövde, omurga boyunca uzanan yuvarlak uçlu bir şerittir. En derin temas: { rock, depth, nx, ny }; (nx, ny) taştan
// gövdeye bakar. Temas yoksa null.
export function hullContact(x, y, angle, length) {
    const halfWidth = BOAT_HULL_HALF_WIDTH[length] * LOCAL_BOAT_SCALE * 0.85;
    const keel = BOAT_HULL_LENGTH[length] * LOCAL_BOAT_SCALE - halfWidth;
    const cos = Math.cos(angle), sin = Math.sin(angle);
    let deepest = null;
    for (const rock of rocksIn(x - MAX_REACH, y - MAX_REACH, x + MAX_REACH, y + MAX_REACH)) {
        const [px, py] = nearestOnSegment(rock.x, rock.y, x - cos * keel, y - sin * keel, x + cos * keel, y + sin * keel);
        const distance = Math.hypot(px - rock.x, py - rock.y), depth = rock.radius + halfWidth - distance;
        if (depth <= 0 || depth <= deepest?.depth) continue;
        const [nx, ny] = distance > 0.01 ? [(px - rock.x) / distance, (py - rock.y) / distance] : [-cos, -sin];
        deepest = { rock, depth, nx, ny };
    }
    return deepest;
}

// Rota taşlara dönüşlerde de değmeyecek kadar uzaktan geçer. Rotanın başı ya da sonu (free) taşa daha yakınsa
// o taşa ondan fazla yaklaşmaması yeter.
const ROUTE_MARGIN = 25;
export function rockOnRoute(a, b, length) {
    const hull = BOAT_HULL_LENGTH[length] * LOCAL_BOAT_SCALE, side = BOAT_HULL_HALF_WIDTH[length] * LOCAL_BOAT_SCALE;
    const left = Math.min(a.x, b.x) - MAX_REACH, right = Math.max(a.x, b.x) + MAX_REACH;
    const top = Math.min(a.y, b.y) - MAX_REACH, bottom = Math.max(a.y, b.y) + MAX_REACH;
    return rocksIn(left, top, right, bottom).some(rock => {
        const [px, py] = nearestOnSegment(rock.x, rock.y, a.x, a.y, b.x, b.y);
        let limit = rock.radius + hull + ROUTE_MARGIN;
        for (const end of [a, b]) {
            if (end.free) limit = Math.min(limit, Math.max(rock.radius + side * 0.8, Math.hypot(end.x - rock.x, end.y - rock.y) - 1));
        }
        return Math.hypot(px - rock.x, py - rock.y) < limit;
    });
}
