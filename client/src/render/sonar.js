import { boat } from '../core/entities.js';
import { gameState, playerState } from '../core/state.js';
import { gameNow, stormLevel } from '../game/calendar.js';
import { createCoastStroker, vectorLandPath } from '../game/coastline.js';
import { SPECIES_CONFIG } from '../game/config.js';
import { getDistress } from '../game/distress.js';
import { rocksIn } from '../game/rocks.js';
import { PREDATORS } from '../game/predator-rules.js';
import { packVisibility } from '../game/predators.js';
import { formatFishAmount, getSonarClarity, getSonarRange } from '../game/upgrades.js';
import { formatMiles, worldHeight, worldWidth } from '../game/world.js';
import { bathymetryCanvas } from './terrain.js';

const strokeCoast = createCoastStroker();
const TAU = Math.PI * 2;
const TRAIL_ANGLE = 1.3, TRAIL_STEPS = 26;
const ECHO_LIFETIME = TAU * 1.5;

const sonarCanvas = document.getElementById('sonarCanvas');
const sonarTarget = document.getElementById('sonarTarget');
const sctx = sonarCanvas.getContext('2d');

// Çizim CSS pikseliyle yapılır; tuvalin gerçek çözünürlüğü ekran yoğunluğuna uyar.
let cssSize = 0;
new ResizeObserver(([entry]) => { cssSize = entry.contentRect.width; }).observe(sonarCanvas);

function fitCanvas() {
    const pixels = Math.round(cssSize * Math.min(window.devicePixelRatio || 1, 3));
    if (sonarCanvas.width !== pixels) sonarCanvas.width = sonarCanvas.height = pixels;
    sctx.setTransform(pixels / cssSize, 0, 0, pixels / cssSize, 0, 0);
}

// Sürü veya avcı grubu -> taramanın onu son gördüğü yer. `sweep` toplam tarama açısıdır.
const echoes = new Map();
let sweep = 0;
const wrap = angle => ((angle % TAU) + TAU) % TAU;

function detect(target, x, y, range, advance, live = false) {
    const dx = x - boat.x, dy = y - boat.y;
    if (Math.hypot(dx, dy) > range) return;
    if (live || wrap(sweep - Math.atan2(dy, dx)) <= advance) echoes.set(target, { x, y, sweep });
}

function detectTargets(range, advance) {
    const groups = new Map();
    for (const f of gameState.fishes) {
        if (f.caught || f.motionVisible === false) continue;
        let group = groups.get(f.school);
        if (!group) { group = { x: 0, y: 0, count: 0 }; groups.set(f.school, group); }
        group.x += f.x; group.y += f.y; group.count++;
    }
    for (const [school, { x, y, count }] of groups) detect(school, x / count, y / count, range, advance);
    // Saldıran grup taramayı beklemeden görünür.
    for (const pack of gameState.predators) {
        if (packVisibility(pack) >= 0.5) detect(pack, pack.x, pack.y, range, advance, pack.state !== 'roam');
    }
    for (const [target, echo] of echoes) {
        if (sweep - echo.sweep > ECHO_LIFETIME) echoes.delete(target);
    }
}

function drawSeabed(r, range) {
    const scale = r / range;
    sctx.fillStyle = '#02130f';
    sctx.fillRect(-r, -r, r * 2, r * 2);
    sctx.save();
    sctx.scale(scale, scale);
    sctx.translate(-boat.x, -boat.y);
    sctx.globalAlpha = 0.38;
    sctx.drawImage(bathymetryCanvas, 0, 0, worldWidth, worldHeight);
    sctx.globalAlpha = 1;
    sctx.fillStyle = '#1b2a20';
    sctx.fill(vectorLandPath);
    // Kıyıdan dönen güçlü yankı: geniş soluk hale ve parlak kenar
    sctx.strokeStyle = 'rgba(163, 230, 120, 0.2)';
    sctx.lineWidth = 5 / scale;
    const view = [boat.x - range, boat.y - range, boat.x + range, boat.y + range];
    strokeCoast(sctx, ...view);
    sctx.strokeStyle = 'rgba(190, 232, 160, 0.8)';
    sctx.lineWidth = 1.2 / scale;
    strokeCoast(sctx, ...view);
    sctx.restore();
}

// Her parazit noktası, tarama üzerinden geçince yer değiştirir ve sonra söner.
function drawNoise(r, amount) {
    const count = Math.round(170 * amount);
    sctx.fillStyle = '#6ee7b7';
    for (let i = 0; i < count; i++) {
        const angle = i * 2.399963 % TAU;
        const age = wrap(sweep - angle);
        const turn = Math.round((sweep - age - angle) / TAU);
        const seed = Math.abs(Math.sin(i * 12.9898 + turn * 78.233) * 43758.5453) % 1;
        const distance = r * Math.sqrt(seed);
        sctx.globalAlpha = 0.4 * (1 - age / TAU);
        sctx.fillRect(Math.cos(angle) * distance, Math.sin(angle) * distance, 1.2, 1.2);
    }
    sctx.globalAlpha = 1;
}

function drawScale(r) {
    sctx.strokeStyle = 'rgba(52, 211, 153, 0.22)';
    sctx.lineWidth = 1;
    sctx.beginPath();
    for (let i = 1; i <= 3; i++) {
        sctx.moveTo(r * i / 3, 0);
        sctx.arc(0, 0, r * i / 3, 0, TAU);
    }
    sctx.moveTo(-r, 0); sctx.lineTo(r, 0);
    sctx.moveTo(0, -r); sctx.lineTo(0, r);
    sctx.stroke();
    sctx.strokeStyle = 'rgba(110, 231, 183, 0.6)';
    sctx.beginPath();
    for (let i = 0; i < 36; i++) {
        const angle = i * TAU / 36, inner = r - (i % 3 ? 3 : 6);
        sctx.moveTo(Math.cos(angle) * inner, Math.sin(angle) * inner);
        sctx.lineTo(Math.cos(angle) * r, Math.sin(angle) * r);
    }
    sctx.stroke();
}

function drawSweep(r) {
    sctx.save();
    sctx.rotate(sweep % TAU);
    const step = TRAIL_ANGLE / TRAIL_STEPS;
    for (let i = 0; i < TRAIL_STEPS; i++) {
        sctx.fillStyle = `rgba(52, 211, 153, ${0.3 * (1 - i / TRAIL_STEPS) ** 2})`;
        sctx.beginPath();
        sctx.moveTo(0, 0);
        sctx.arc(0, 0, r, -(i + 1) * step, -i * step);
        sctx.fill();
    }
    sctx.strokeStyle = 'rgba(167, 243, 208, 0.9)';
    sctx.lineWidth = 1.5;
    sctx.beginPath();
    sctx.moveTo(0, 0);
    sctx.lineTo(r, 0);
    sctx.stroke();
    sctx.restore();
}

function drawSchoolEcho(school, x, y, r, clarity, alpha, now) {
    const species = school.species || 'palamut';
    const stockRatio = Math.min(1, Math.log1p(school.totalPairs) / Math.log1p(5000));
    const size = 2 + stockRatio * r * 0.18;
    const isHuge = species === 'torik' || (species === 'palamut' && school.totalPairs >= 25000);
    // Huzme geniş olduğundan yankı yana yayılır; iyi sonar onu toparlar.
    const smear = 1.75 - clarity * 0.6;
    sctx.save();
    sctx.translate(x, y);
    sctx.rotate(Math.atan2(y, x));
    sctx.scale(1, smear);
    const halo = species === 'lufer' ? '#facc15' : isHuge ? '#fb7185' : '#93c5fd';
    const color = SPECIES_CONFIG[species].sonarColor;
    const glow = sctx.createRadialGradient(0, 0, 0, 0, 0, size * 1.15);
    glow.addColorStop(0, '#f0fdf4');
    glow.addColorStop(0.18, color);
    glow.addColorStop(0.42, `${color}b0`);
    glow.addColorStop(0.65, `${halo}55`);
    glow.addColorStop(1, `${halo}00`);
    sctx.globalAlpha = alpha;
    sctx.fillStyle = glow;
    sctx.beginPath();
    sctx.arc(0, 0, size * 1.15, 0, TAU);
    sctx.fill();
    // Tek tek balıklardan dönen tanecikler; dizilişi sürüye özgüdür.
    sctx.fillStyle = color;
    for (let i = 0; i < 12; i++) {
        const angle = i * 2.399963 + school.id;
        const distance = size * (0.35 + 0.75 * (Math.abs(Math.sin(i * 12.9898 + school.id * 78.233) * 43758.5453) % 1));
        sctx.fillRect(Math.cos(angle) * distance, Math.sin(angle) * distance, 1.3, 1.3 / smear);
    }
    sctx.restore();

    // Hareketli saatindeki sürü sonarda halka yayar.
    const activity = roomRules.speciesActivity(species, now);
    if (activity <= 0) return;
    const pulse = performance.now() / 1400 % 1;
    sctx.strokeStyle = `rgba(254, 240, 138, ${activity * (1 - pulse)})`;
    sctx.lineWidth = 1.5;
    sctx.beginPath();
    sctx.arc(x, y, size + 1 + pulse * 7, 0, TAU);
    sctx.stroke();
}

// Yunuslar sürülerden ayrılsın diye üçgenle gösterilir; saldırırken yanıp söner.
function drawPredatorEcho(pack, x, y, unit, alpha) {
    if (pack.state !== 'roam' && Math.floor(performance.now() / 180) % 2) return;
    const size = (5 + Math.sqrt(pack.members.length) * 1.6) * unit;
    sctx.globalAlpha = Math.max(0.6, alpha);
    sctx.beginPath();
    sctx.moveTo(x, y - size);
    sctx.lineTo(x + size * 0.9, y + size * 0.7);
    sctx.lineTo(x - size * 0.9, y + size * 0.7);
    sctx.closePath();
    sctx.fillStyle = PREDATORS[pack.type].color;
    sctx.fill();
    sctx.strokeStyle = '#7f1d1d';
    sctx.lineWidth = 1.5;
    sctx.stroke();
    sctx.globalAlpha = 1;
}

// Taşlar sabit ve sert yankı verir: kehribar rengi, köşeli lekeler. Tarama üstlerinden geçince parlar, hiç kaybolmaz.
function drawRockEchoes(r, range, unit) {
    const scale = r / range;
    for (const rock of rocksIn(boat.x - range, boat.y - range, boat.x + range, boat.y + range)) {
        const dx = rock.x - boat.x, dy = rock.y - boat.y;
        if (Math.hypot(dx, dy) > range) continue;
        const age = wrap(sweep - Math.atan2(dy, dx)) / TAU;
        const size = Math.max(2 * unit, rock.radius * scale * 1.25);
        sctx.save();
        sctx.translate(dx * scale, dy * scale);
        sctx.rotate(rock.x % 7);
        sctx.globalAlpha = 0.28 * (1 - age);
        sctx.fillStyle = '#fb923c';
        sctx.beginPath();
        sctx.arc(0, 0, size * 2.1, 0, TAU);
        sctx.fill();
        sctx.globalAlpha = 0.55 + 0.45 * (1 - age) ** 2;
        sctx.fillStyle = '#fdba74';
        sctx.strokeStyle = '#7c2d12';
        sctx.lineWidth = 0.8;
        sctx.beginPath();
        for (const [x, y] of [[0, -1.15], [0.8, -0.35], [1.1, 0.5], [0.1, 0.9], [-0.95, 0.6], [-0.8, -0.5]]) sctx.lineTo(x * size, y * size);
        sctx.closePath();
        sctx.fill();
        sctx.stroke();
        sctx.restore();
    }
}

// İmdat sinyali; menzil dışındaysa ekranın kenarında yönü gösterir.
function drawDistressEcho(r, range, unit, now) {
    const call = getDistress(now);
    if (!call) return;
    const dx = call.x - boat.x, dy = call.y - boat.y, distance = Math.hypot(dx, dy), pulse = performance.now() / 900 % 1;
    const reach = Math.min(distance / range, 1) * (r - 7 * unit), x = dx / Math.max(1, distance) * reach, y = dy / Math.max(1, distance) * reach;
    sctx.fillStyle = '#ef4444';
    sctx.strokeStyle = '#ffffff';
    sctx.lineWidth = 1.2;
    sctx.beginPath();
    sctx.arc(x, y, 4 * unit, 0, TAU);
    sctx.fill();
    sctx.stroke();
    sctx.strokeStyle = `rgba(252, 165, 165, ${1 - pulse})`;
    sctx.beginPath();
    sctx.arc(x, y, (4 + pulse * 9) * unit, 0, TAU);
    sctx.stroke();
}

function drawBoatMarker(unit) {
    sctx.save();
    sctx.rotate(boat.angle);
    sctx.scale(unit, unit);
    sctx.fillStyle = '#ffffff';
    sctx.beginPath();
    sctx.moveTo(7, 0);
    sctx.lineTo(-4, 3.5);
    sctx.lineTo(-4, -3.5);
    sctx.fill();
    sctx.restore();
}

// 2. seviye en yakın sürünün mesafesini, 3. seviye türünü, 5. seviye miktarını da yazar.
function showTarget(nearest) {
    const level = playerState.sonarLevel;
    sonarTarget.classList.toggle('hidden', level < 2);
    if (level < 2) return;
    let text = 'Sürü yok';
    if (nearest) {
        const { school, distance } = nearest;
        const species = school.species || 'palamut';
        text = `${level >= 3 ? SPECIES_CONFIG[species].name : 'Sürü'} · ${formatMiles(distance)}`;
        if (level >= 5) text += ` · ${formatFishAmount(species, Math.round(school.totalPairs))}`;
    }
    if (sonarTarget.textContent !== text) sonarTarget.textContent = text;
}

export function drawSonar() {
    const advance = wrap(gameState.sonarAngle - sweep);
    sweep += advance;
    const range = getSonarRange();
    detectTargets(range, advance);
    if (cssSize <= 0) return;

    fitCanvas();
    const r = cssSize / 2 - 2;
    const unit = Math.max(0.75, Math.min(1, cssSize / 224));
    const clarity = getSonarClarity();
    const now = gameNow();
    sctx.clearRect(0, 0, cssSize, cssSize);
    sctx.save();
    sctx.translate(cssSize / 2, cssSize / 2);
    sctx.beginPath();
    sctx.arc(0, 0, r, 0, TAU);
    sctx.clip();

    drawSeabed(r, range);
    drawNoise(r, 1 - clarity + stormLevel(now) * 0.5);
    drawScale(r);
    drawSweep(r);
    drawRockEchoes(r, range, unit);

    let nearest = null;
    const packs = [];
    for (const [target, echo] of echoes) {
        const dx = echo.x - boat.x, dy = echo.y - boat.y;
        const distance = Math.hypot(dx, dy);
        if (distance > range) continue;
        const x = dx / range * r, y = dy / range * r;
        const age = (sweep - echo.sweep) / TAU;
        // Bir tur boyunca söner ama okunur kalır; yeniden görülmezse kaybolur.
        const alpha = age <= 1 ? 1 - age * 0.55 : 0.45 * Math.max(0, 1 - (age - 1) * 2);
        if (target.members) {
            packs.push([target, x, y, alpha]);
            continue;
        }
        drawSchoolEcho(target, x, y, r, clarity, alpha, now);
        sctx.globalAlpha = 1;
        if (!nearest || distance < nearest.distance) nearest = { school: target, distance };
    }
    for (const [pack, x, y, alpha] of packs) drawPredatorEcho(pack, x, y, unit, alpha);
    drawDistressEcho(r, range, unit, now);
    drawBoatMarker(unit);
    sctx.restore();
    showTarget(nearest);
}
