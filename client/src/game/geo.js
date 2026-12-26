import { boat } from '../core/entities.js';
import { gameState, playerState } from '../core/state.js';
import { vectorLandEntries } from './coastline.js';
import { BOAT_HULL_LENGTH, harborBerths, LOCAL_BOAT_SCALE, MAX_SEA_DEPTH, OPEN_SEA_DEPTH, ownsBoat } from './config.js';
import {
    HARBOR_PORT, HARBOR_QUAY, HARBOR_SHORE_COS, HARBOR_SHORE_SIN, HARBOR_SOLIDS, PORT_RADIUS,
    SERVICE_PORTS, worldHeight, worldWidth, YARD_PORT
} from './world.js';

// Bozuk raster depthB64 yerine doğrudan keskin vektör kıyı poligonlarından gerçek mesafe haritası (160x136)
const DIST_GRID_W = 160;
const DIST_GRID_H = Math.round(DIST_GRID_W * (worldHeight / worldWidth));
const shoreDistGrid = new Float32Array(DIST_GRID_W * DIST_GRID_H);

(function buildCleanShoreDistanceGrid() {
    const landMask = new Uint8Array(DIST_GRID_W * DIST_GRID_H);
    const dist = new Float32Array(DIST_GRID_W * DIST_GRID_H);
    const INF = 1e6;
    for (let gy = 0; gy < DIST_GRID_H; gy++) {
        const wy = ((gy + 0.5) / DIST_GRID_H) * worldHeight;
        for (let gx = 0; gx < DIST_GRID_W; gx++) {
            const wx = ((gx + 0.5) / DIST_GRID_W) * worldWidth;
            const idx = gy * DIST_GRID_W + gx;
            if (isInsideLand(wx, wy)) {
                landMask[idx] = 1;
                dist[idx] = 0;
            } else {
                dist[idx] = INF;
            }
        }
    }
    // İki yönlü Öklid benzeri Chamfer mesafe dönüşümü (hızlı ve pürüzsüz)
    const ORTHO = 1.0, DIAG = 1.4142;
    for (let gy = 0; gy < DIST_GRID_H; gy++) {
        for (let gx = 0; gx < DIST_GRID_W; gx++) {
            const i = gy * DIST_GRID_W + gx;
            let d = dist[i];
            if (d === 0) continue;
            if (gx > 0) d = Math.min(d, dist[i - 1] + ORTHO);
            if (gy > 0) {
                d = Math.min(d, dist[i - DIST_GRID_W] + ORTHO);
                if (gx > 0) d = Math.min(d, dist[i - DIST_GRID_W - 1] + DIAG);
                if (gx < DIST_GRID_W - 1) d = Math.min(d, dist[i - DIST_GRID_W + 1] + DIAG);
            }
            dist[i] = d;
        }
    }
    for (let gy = DIST_GRID_H - 1; gy >= 0; gy--) {
        for (let gx = DIST_GRID_W - 1; gx >= 0; gx--) {
            const i = gy * DIST_GRID_W + gx;
            let d = dist[i];
            if (d === 0) continue;
            if (gx < DIST_GRID_W - 1) d = Math.min(d, dist[i + 1] + ORTHO);
            if (gy < DIST_GRID_H - 1) {
                d = Math.min(d, dist[i + DIST_GRID_W] + ORTHO);
                if (gx > 0) d = Math.min(d, dist[i + DIST_GRID_W - 1] + DIAG);
                if (gx < DIST_GRID_W - 1) d = Math.min(d, dist[i + DIST_GRID_W + 1] + DIAG);
            }
            dist[i] = d;
        }
    }
    // Kıyıdan 22 grid hücresi açıkta tam açık derinliğe ulaş (~0..1)
    const NORM_DIST = 20.0;
    for (let i = 0; i < dist.length; i++) {
        shoreDistGrid[i] = Math.max(0, Math.min(1, dist[i] / NORM_DIST));
    }
})();

export function smooth01(t) {
    const c = Math.max(0, Math.min(1, t));
    return c * c * (3 - 2 * c);
}

function sampleShoreFactor(x, y) {
    const fx = Math.max(0, Math.min(DIST_GRID_W - 1.001, (x / worldWidth) * (DIST_GRID_W - 1)));
    const fy = Math.max(0, Math.min(DIST_GRID_H - 1.001, (y / worldHeight) * (DIST_GRID_H - 1)));
    const x0 = Math.floor(fx), y0 = Math.floor(fy);
    const tx = fx - x0, ty = fy - y0;
    const d00 = shoreDistGrid[y0 * DIST_GRID_W + x0];
    const d10 = shoreDistGrid[y0 * DIST_GRID_W + x0 + 1];
    const d01 = shoreDistGrid[(y0 + 1) * DIST_GRID_W + x0];
    const d11 = shoreDistGrid[(y0 + 1) * DIST_GRID_W + x0 + 1];
    const top = d00 + (d10 - d00) * tx;
    const bot = d01 + (d11 - d01) * tx;
    return Math.max(0, Math.min(1, top + (bot - top) * ty));
}

// Gerçek Marmara Adaları batimetrisine göre kesintisiz, bloksuz derinlik alanı (1 kulaç ≈ 1.83 m, açık deniz tavanı 30 kulaç)
export function sampleBathymetryDepth(x, y) {
    const nx = Math.max(0, Math.min(1, x / worldWidth));
    const ny = Math.max(0, Math.min(1, y / worldHeight));
    const shore = sampleShoreFactor(x, y); // vektör kıyıdan gerçek mesafe (0..1)

    // Taban açık deniz hedefi
    let target = 20.0;

    // 1) Marmara & Ekinlik kuzeyi ve kuzeybatı açık Marmara: hızla 80 m+ (26–30 kulaç)
    const northOpen = smooth01((0.30 - ny) / 0.22);
    const nwOpen = smooth01((0.28 - nx) / 0.24) * smooth01((0.55 - ny) / 0.28);
    const openDeepWeight = Math.max(northOpen, nwOpen);
    target = target * (1 - openDeepWeight) + 30.0 * openDeepWeight;

    // 2) Erdek Körfezi / Güney Marmara ortası: ort. 34 m (~19 kulaç), en derin yeri ~55 m (30 kulaç)
    const erdekDeep = Math.exp(-(Math.pow((nx - 0.60) / 0.23, 2) + Math.pow((ny - 0.77) / 0.14, 2)));
    target = target * (1 - erdekDeep * 0.65) + 28.0 * (erdekDeep * 0.65);

    // 3) Avşa–Marmara Adası arası boğaz: ~35 m'ye kadar (12–19 kulaç)
    const avsaMarmaraStrait = Math.exp(-(Math.pow((nx - 0.45) / 0.14, 2) + Math.pow((ny - 0.31) / 0.08, 2)));
    target = target * (1 - avsaMarmaraStrait * 0.7) + 17.5 * (avsaMarmaraStrait * 0.7);

    // 4) Avşa–Paşalimanı–Koyun–Kapıdağ arası iç sular: en fazla ~16 m (3–9 kulaç)
    const innerArchipelago = Math.exp(-(Math.pow((nx - 0.50) / 0.14, 2) + Math.pow((ny - 0.50) / 0.09, 2)));
    target = target * (1 - innerArchipelago * 0.88) + 8.5 * (innerArchipelago * 0.88);

    // 5) Avşa–Ekinlik arası sığ eşik: 1–4 m (~1–2 kulaç)
    const avsaEkinlikBar = Math.exp(-(Math.pow((nx - 0.33) / 0.045, 2) + Math.pow((ny - 0.385) / 0.032, 2)));
    target = target * (1 - avsaEkinlikBar * 0.96) + 1.8 * (avsaEkinlikBar * 0.96);

    // Kuzey açıklarında kıyıdan hızla derinleşme, iç sularda yumuşak kıyı sahanlığı
    const rampExp = openDeepWeight > 0.3 ? 0.42 : 0.68;
    const depth = 1.0 + Math.pow(shore, rampExp) * Math.max(0.8, target - 1.0);
    const seaDepth = Math.max(1, Math.min(OPEN_SEA_DEPTH, depth));
    return reefRules.depth(x, y, seaDepth + (MAX_SEA_DEPTH - seaDepth) * trenchFactor(x, y));
}

// 6) Kuzeyi batıdan doğuya geçen derin çukur; kenarları düz görünmesin diye kıvrılır.
function trenchFactor(x, y) {
    const wobble = Math.sin(x / 910 + y / 1430) * 420 + Math.sin(x / 2100 - y / 900) * 520;
    const axis = 4800 + 1700 * Math.sin(x / 8200) + wobble;
    return smooth01(1.5 - Math.abs(y - axis) / 2300) * smooth01((x - 17000 + wobble) / 4500);
}

export function getDepthAtY(y, x = boat.x) {
    if (isInsideLand(x, y)) return 0;
    return Math.max(1, Math.min(MAX_SEA_DEPTH, Math.round(sampleBathymetryDepth(x, y))));
}

export function isInsideLand(x, y) {
    if (x < 0 || x >= worldWidth || y < 0 || y >= worldHeight) return true;
    for (let k = 0; k < vectorLandEntries.length; k++) {
        const entry = vectorLandEntries[k];
        if (x < entry.minX || x > entry.maxX || y < entry.minY || y > entry.maxY) continue;
        let inside = false;
        const edges = entry.bands.get(Math.floor(y / entry.bandSize)) || [];
        for (const [a, b] of edges) {
            const xi = a[0], yi = a[1];
            const xj = b[0], yj = b[1];
            const intersect = ((yi > y) !== (yj > y)) &&
                (x < ((xj - xi) * (y - yi)) / (yj - yi) + xi);
            if (intersect) inside = !inside;
        }
        if (inside) return true;
    }
    return false;
}

export function keepInWater(entity, previousX, previousY) {
    if (!isInsideLand(entity.x, entity.y)) return false;
    entity.x = previousX;
    entity.y = previousY;
    return true;
}

export function isNearDock() {
    return getFuelStations().some(port => Math.hypot(boat.x - port.x, boat.y - port.y) <= (port.radius ?? PORT_RADIUS));
}

export function getServicePort() {
    if (gameState.mode !== 'PLAYING' || gameState.isTowing || gameState.phase !== 'IDLE') return null;
    return SERVICE_PORTS.find(port => Math.hypot(boat.x - port.x, boat.y - port.y) <= (port.radius ?? PORT_RADIUS)) || null;
}

export function isAtFleetDock() {
    const port = getServicePort();
    return port === HARBOR_PORT || port === YARD_PORT;
}

export function isHarborObstruction(worldX, worldY, length = playerState.boatLengthMeters) {
    const dx = worldX - HARBOR_PORT.shoreX, dy = worldY - HARBOR_PORT.shoreY;
    const x = dx * HARBOR_SHORE_COS + dy * HARBOR_SHORE_SIN;
    const y = dx * HARBOR_SHORE_SIN - dy * HARBOR_SHORE_COS;
    const clearance = BOAT_HULL_LENGTH[length] * LOCAL_BOAT_SCALE;
    if (Math.abs(x) > 655 + clearance || y < HARBOR_QUAY[1] - clearance || y > 932 + clearance) return false;
    const overlaps = ([left, top, width, height], padding = 0) => {
        const dx = Math.max(left - x, x - left - width, 0);
        const dy = Math.max(top - y, y - top - height, 0);
        return Math.hypot(dx, dy) < clearance + padding;
    };
    if (HARBOR_SOLIDS.some(solid => overlaps(solid))) return true;
    return harborBerths.some(berth => ownsBoat(berth.length) && berth.length !== playerState.boatLengthMeters
        && overlaps(berth.bounds, 4));
}

export function getFuelStations() {
    return SERVICE_PORTS.filter(port => port.fuel);
}
