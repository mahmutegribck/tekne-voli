// Kel taşlar ve mercan başları: su altındaki etekleri, yüzeye çıkan tepeleri, köpükleri, harita işaretleri ve çarpma anı.
import { camera } from '../core/entities.js';
import { gameState } from '../core/state.js';
import { ROCK_GROUPS, rocksIn } from '../game/rocks.js';
import { ctx } from '../ui/dom.js';

const TAU = Math.PI * 2;
const SPRITE = 256;
const UNIT = 66; // görselde bir taş yarıçapı
const MAX_RADIUS = 80;
// Bu yakınlığın altında taşın kendisi seçilmez, deniz haritasındaki gibi işareti çizilir.
const SYMBOL_ZOOM = 0.16;
const LABEL_ZOOM = 0.07;
const VARIANTS = 8;

// Dıştan içe: ıslak kenar, yosun, gövde, ışık alan yüz, tepe.
const LOOKS = {
    rock: {
        halo: '126, 214, 188', skirt: ['rgba(16, 70, 68, .5)', 'rgba(24, 58, 52, .8)'],
        layers: ['#26332f', '#4a5a41', '#827b69', '#aaa189', '#cdc4ab'], crack: '#3a372e', speck: ['#f1ead6', '#5f6a4c', '#6b6555']
    },
    coral: {
        halo: '150, 214, 176', skirt: ['rgba(92, 58, 72, .5)', 'rgba(88, 48, 56, .8)'],
        layers: ['#432b33', '#7b4a49', '#a87259', '#c99a75', '#e6c9a0'], crack: '#5b3431', speck: ['#f3dcb8', '#7d4640', '#8c5a4a']
    }
};

function randomFrom(seed) {
    let state = seed >>> 0;
    return () => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return state / 4294967296;
    };
}

// Köşeli kaya sınırı; yarıçapı 1 çevresinde oynar.
function rockOutline(random) {
    const [a, b, c] = [random() * TAU, random() * TAU, random() * TAU];
    return Array.from({ length: 22 }, (_, i) => {
        const angle = i / 22 * TAU;
        const edge = 0.94 + 0.1 * Math.sin(angle * 2 + a) + 0.07 * Math.sin(angle * 3 + b) + 0.04 * Math.sin(angle * 7 + c) + (random() - 0.5) * 0.09;
        return [Math.cos(angle) * edge, Math.sin(angle) * edge];
    });
}

function traceOutline(target, points, scale, dx = 0, dy = 0) {
    target.beginPath();
    for (const [x, y] of points) target.lineTo(x * scale + dx, y * scale + dy);
    target.closePath();
}

function createCanvas() {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = SPRITE;
    const paint = canvas.getContext('2d');
    paint.translate(SPRITE / 2, SPRITE / 2);
    paint.scale(UNIT, UNIT);
    paint.lineJoin = paint.lineCap = 'round';
    return [canvas, paint];
}

function makeVariant(look, seed) {
    const random = randomFrom(seed);
    const outline = rockOutline(random);

    const [base, under] = createCanvas();
    const halo = under.createRadialGradient(0, 0, 0.7, 0, 0, 1.9);
    halo.addColorStop(0, `rgba(${look.halo}, .62)`);
    halo.addColorStop(0.5, `rgba(${look.halo}, .3)`);
    halo.addColorStop(1, `rgba(${look.halo}, 0)`);
    under.fillStyle = halo;
    under.fillRect(-2, -2, 4, 4);
    for (const [index, scale] of [1.42, 1.18].entries()) {
        under.fillStyle = look.skirt[index];
        traceOutline(under, outline, scale, 0.04, 0.05);
        under.fill();
    }

    const [top, paint] = createCanvas();
    // Işık sol üstten gelir; katmanlar tepeye doğru o yana kayar.
    const steps = [[0.98, 0, 0], [0.91, -0.01, -0.015], [0.81, -0.03, -0.04], [0.58, -0.1, -0.12], [0.32, -0.17, -0.2]];
    for (const [index, [scale, dx, dy]] of steps.entries()) {
        paint.fillStyle = look.layers[index];
        // Her katmanın köşeleri biraz farklıdır, yoksa iç içe halkalar gibi görünür.
        const points = index < 2 ? outline : outline.map(([x, y]) => {
            const bend = 1 + (random() - 0.5) * 0.09 * index;
            return [x * bend, y * bend];
        });
        traceOutline(paint, points, scale, dx, dy);
        paint.fill();
    }
    paint.save();
    traceOutline(paint, outline, 0.9);
    paint.clip();
    const shade = paint.createLinearGradient(-0.6, -0.7, 0.65, 0.75);
    shade.addColorStop(0, 'rgba(255, 246, 214, .22)');
    shade.addColorStop(0.45, 'rgba(0, 0, 0, 0)');
    shade.addColorStop(1, 'rgba(10, 22, 26, .58)');
    paint.fillStyle = shade;
    paint.fillRect(-1, -1, 2, 2);
    for (let i = 0; i < 5; i++) {
        let angle = random() * TAU, x = Math.cos(angle) * 0.12 - 0.1, y = Math.sin(angle) * 0.12 - 0.1;
        paint.beginPath();
        paint.moveTo(x, y);
        for (let step = 0; step < 4; step++) {
            angle += (random() - 0.5) * 0.9;
            x += Math.cos(angle) * 0.22;
            y += Math.sin(angle) * 0.22;
            paint.lineTo(x, y);
        }
        paint.globalAlpha = 0.5;
        paint.strokeStyle = look.crack;
        paint.lineWidth = 0.022 + random() * 0.02;
        paint.stroke();
        // Çatlağın ışık alan kenarı
        paint.translate(0.018, 0.022);
        paint.globalAlpha = 0.25;
        paint.strokeStyle = '#fff7e0';
        paint.lineWidth = 0.014;
        paint.stroke();
        paint.translate(-0.018, -0.022);
    }
    for (let i = 0; i < 80; i++) {
        const angle = random() * TAU, distance = 0.85 * Math.sqrt(random());
        paint.globalAlpha = 0.25 + random() * 0.4;
        paint.fillStyle = look.speck[Math.floor(random() * look.speck.length)];
        paint.beginPath();
        paint.arc(Math.cos(angle) * distance, Math.sin(angle) * distance, 0.012 + random() * 0.028, 0, TAU);
        paint.fill();
    }
    paint.restore();
    return { outline, base, top };
}

const variants = Object.fromEntries(Object.entries(LOOKS).map(([kind, look], order) =>
    [kind, Array.from({ length: VARIANTS }, (_, i) => makeVariant(look, 4099 + order * 977 + i * 131))]));
const variantOf = ({ kind, x, y }) => variants[kind][(x * 7 + y * 3) % VARIANTS];

const visibleRocks = (left, top, right, bottom) => camera.zoom < SYMBOL_ZOOM ? []
    : rocksIn(left - MAX_RADIUS * 2, top - MAX_RADIUS * 2, right + MAX_RADIUS * 2, bottom + MAX_RADIUS * 2);

function drawSprite(sprite, { x, y, radius }) {
    const size = SPRITE / UNIT * radius;
    ctx.drawImage(sprite, x - size / 2, y - size / 2, size, size);
}

// Deniz yüzeyinin altında kalan etekler.
export function drawRockBases(left, top, right, bottom) {
    for (const rock of visibleRocks(left, top, right, bottom)) drawSprite(variantOf(rock).base, rock);
}

// Yüzeye çıkan tepeler ve çevrelerinde kırılan dalga. wind: 0 sakin, 1 fırtına. gust: rüzgârın zamanla birikmiş hâli (scene.js).
export function drawRockTops(left, top, right, bottom, time, wind, gust) {
    const rocks = visibleRocks(left, top, right, bottom);
    ctx.save();
    ctx.lineJoin = ctx.lineCap = 'round';
    for (const rock of rocks) {
        const variant = variantOf(rock), phase = rock.x * 0.13 + rock.y * 0.07;
        const swell = 0.5 + 0.5 * Math.sin(time * 1.1 + gust * 1.3 + phase);
        ctx.save();
        ctx.translate(rock.x, rock.y);
        // Kabaran dalga taşın çevresinde açılıp söner.
        const spread = (time * 0.24 + gust * 0.3 + phase) % 1;
        ctx.strokeStyle = '#e9fff6';
        ctx.globalAlpha = (0.25 + wind * 0.3) * (1 - spread);
        ctx.lineWidth = 2.5 + wind * 3;
        ctx.setLineDash([rock.radius * 0.9, rock.radius * 0.35, rock.radius * 0.3, rock.radius * 0.5]);
        traceOutline(ctx, variant.outline, rock.radius * (1.08 + spread * (0.3 + wind * 0.4)));
        ctx.stroke();
        // Taşın dibinde yumuşak bir çalkantı, üstünde yer yer kopan köpük.
        ctx.setLineDash([]);
        ctx.globalAlpha = 0.2 + swell * 0.14;
        ctx.lineWidth = rock.radius * (0.26 + (0.1 + wind * 0.25) * swell);
        traceOutline(ctx, variant.outline, rock.radius);
        ctx.stroke();
        ctx.globalAlpha = 0.6 + swell * 0.3;
        ctx.strokeStyle = '#f6fffc';
        ctx.lineWidth = rock.radius * (0.07 + (0.05 + wind * 0.1) * swell);
        ctx.setLineDash([0.75, 0.2, 0.12, 0.28, 0.4, 0.16, 0.05, 0.22].map(part => part * rock.radius));
        ctx.lineDashOffset = phase * 10 - time * 2 - gust * 7;
        ctx.stroke();
        ctx.restore();
        drawSprite(variant.top, rock);
    }
    drawImpact();
    ctx.restore();
}

// Çarpınca su ve taş parçaları tekneye doğru sıçrar.
const IMPACT_SECONDS = 0.95;
function drawImpact() {
    const { impact } = gameState;
    if (!impact) return;
    const age = (performance.now() - impact.startedAt) / 1000 / IMPACT_SECONDS;
    if (age >= 1) {
        gameState.impact = null;
        return;
    }
    const { x, y, nx, ny, strength } = impact, facing = Math.atan2(ny, nx), ease = 1 - (1 - age) ** 2;
    ctx.save();
    ctx.translate(x, y);
    ctx.globalAlpha = (1 - age) * 0.8;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 6 * (1 - age) + 1;
    ctx.beginPath();
    ctx.arc(0, 0, 12 + ease * 75 * strength, facing - 1.5, facing + 1.5);
    ctx.stroke();
    for (let i = 0; i < 26; i++) {
        const seed = Math.abs(Math.sin(i * 12.9898 + x) * 43758.5453) % 1, spray = i % 4 !== 0;
        const angle = facing + (i / 25 - 0.5) * 2.7, distance = ease * (35 + seed * 95) * (0.5 + strength * 0.6);
        ctx.fillStyle = spray ? '#f4fffd' : impact.kind === 'coral' ? '#c98a6c' : '#5a5346';
        ctx.beginPath();
        ctx.arc(Math.cos(angle) * distance, Math.sin(angle) * distance, (spray ? 4.5 : 3) * (0.5 + seed) * (1 - age * 0.7), 0, TAU);
        ctx.fill();
    }
    ctx.restore();
}

// Deniz haritalarındaki "su yüzündeki taş" işareti: noktalı tehlike çemberi içinde artı ve dört nokta.
function drawSymbol(x, y, px) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(px, px);
    ctx.fillStyle = 'rgba(255, 214, 120, .22)';
    ctx.beginPath();
    ctx.arc(0, 0, 8.5, 0, TAU);
    ctx.fill();
    for (const [color, width] of [['rgba(58, 24, 10, .85)', 3.6], ['#ffd88a', 1.6]]) {
        ctx.strokeStyle = ctx.fillStyle = color;
        ctx.lineWidth = width;
        ctx.lineCap = 'round';
        ctx.setLineDash([0.1, 3.7]);
        ctx.beginPath();
        ctx.arc(0, 0, 8.5, 0, TAU);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(-4.6, 0);
        ctx.lineTo(4.6, 0);
        ctx.moveTo(0, -4.6);
        ctx.lineTo(0, 4.6);
        ctx.stroke();
        for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
            ctx.beginPath();
            ctx.arc(dx * 3, dy * 3, width * 0.45, 0, TAU);
            ctx.fill();
        }
    }
    ctx.restore();
}

export function drawRockMarks(left, top, right, bottom) {
    const px = 1 / camera.zoom, margin = 60 * px;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.lineJoin = 'round';
    for (const { name, kind, x, y, rocks } of ROCK_GROUPS) {
        if (x < left - margin || x > right + margin || y < top - margin || y > bottom + margin) continue;
        const symbol = camera.zoom < SYMBOL_ZOOM;
        // Haritanın tamamında işaretler küçülür, yoksa resiflerin üstünü kapatır.
        if (symbol) drawSymbol(x, y, px * (camera.zoom < LABEL_ZOOM ? 0.72 : 1));
        // Mercan başlarının adı, üstündeki resifin adıyla zaten bellidir.
        if (kind !== 'rock' || camera.zoom < LABEL_ZOOM) continue;
        const labelY = symbol ? y + 22 * px : Math.max(...rocks.map(rock => rock[1] + rock[2] * 1.3)) + 16 * px;
        ctx.font = `italic 700 ${12 * px}px Inter, sans-serif`;
        ctx.strokeStyle = 'rgba(48, 22, 8, .85)';
        ctx.lineWidth = 3 * px;
        ctx.strokeText(name, x, labelY);
        ctx.fillStyle = '#ffdf9e';
        ctx.fillText(name, x, labelY);
    }
    ctx.restore();
}
