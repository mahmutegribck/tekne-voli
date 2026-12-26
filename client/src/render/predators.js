import { camera } from '../core/entities.js';
import { gameState } from '../core/state.js';
import { packVisibility } from '../game/predators.js';
import { ctx } from '../ui/dom.js';

// Üstten görünüm; burun +x yönündedir. l: yarım boy, w: yarım genişlik.
const shape = { l: 29, w: 7.2, back: '#3d5266', side: '#b9c7cf', fin: '#2f4254' };

function finPair(target, x, y, length, sweep, chord) {
    for (const side of [-1, 1]) {
        target.beginPath();
        target.moveTo(x, side * y);
        target.quadraticCurveTo(x - sweep * 0.3, side * (y + length * 0.7), x - sweep, side * (y + length));
        target.quadraticCurveTo(x - sweep * 0.8, side * (y + length * 0.4), x - chord, side * y);
        target.fill();
    }
}

export function drawPredator(target, swim = 0) {
    const { l: L, w: W, back, side, fin } = shape;
    // Yunusun kuyruğu yatay olduğundan üstten geniş görünür ve yana değil aşağı yukarı vurur.
    const flukeLength = 0.75 + 0.25 * Math.cos(swim);

    target.fillStyle = fin;
    target.save();
    target.translate(-L * 0.86, 0);
    target.scale(flukeLength, 1);
    finPair(target, 2, 0.6, W * 1.25, L * 0.3, L * 0.16);
    target.restore();

    finPair(target, L * 0.34, W * 0.75, W * 1.15, L * 0.34, L * 0.18);

    const nose = L * 0.8;
    const body = scale => {
        target.beginPath();
        target.moveTo(nose, 0);
        target.bezierCurveTo(L * 0.8, -W * 1.15 * scale, -L * 0.1, -W * 1.35 * scale, -L * 0.9, -0.8);
        target.lineTo(-L * 0.9, 0.8);
        target.bezierCurveTo(-L * 0.1, W * 1.35 * scale, L * 0.8, W * 1.15 * scale, nose, 0);
        target.closePath();
    };
    target.fillStyle = back;
    target.beginPath();
    target.ellipse(L * 0.84, 0, L * 0.18, W * 0.27, 0, 0, Math.PI * 2);
    target.fill();
    body(1);
    target.fillStyle = side;
    target.fill();
    target.strokeStyle = fin;
    target.lineWidth = 0.6;
    target.stroke();
    body(0.76);
    target.fillStyle = back;
    target.fill();

    // Sırt yüzgeci
    target.fillStyle = fin;
    target.beginPath();
    const dorsal = L * 0.14;
    target.moveTo(dorsal, 0);
    target.quadraticCurveTo(dorsal - L * 0.2, -W * 0.34, dorsal - L * 0.36, 0);
    target.quadraticCurveTo(dorsal - L * 0.2, W * 0.34, dorsal, 0);
    target.fill();
    target.fillStyle = '#17242f';
    target.beginPath();
    target.arc(L * 0.42, 0, 0.8, 0, Math.PI * 2);
    target.fill();
    target.fillStyle = '#0c141b';
    target.beginPath();
    const eyeX = L * 0.55;
    target.arc(eyeX, -W * 0.5, 0.8, 0, Math.PI * 2);
    target.arc(eyeX, W * 0.5, 0.8, 0, Math.PI * 2);
    target.fill();
}

function drawRing(x, y, radius, color, width) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.stroke();
}

export function drawPredators(left, top, right, bottom) {
    for (const effect of gameState.biteEffects) {
        const age = 1 - effect.life / effect.maxLife;
        ctx.save();
        ctx.globalAlpha = 1 - age;
        if (effect.eaten) {
            ctx.fillStyle = 'rgba(190, 40, 50, .4)';
            ctx.beginPath();
            ctx.arc(effect.x, effect.y, 10 + age * 24, 0, Math.PI * 2);
            ctx.fill();
        }
        drawRing(effect.x, effect.y, 8 + age * 34, 'rgba(240, 252, 255, .9)', 3);
        ctx.fillStyle = '#f0fcff';
        for (let i = 0; i < 7; i++) {
            const angle = i * 0.9 + effect.x;
            const distance = 8 + age * (22 + i * 3);
            ctx.beginPath();
            ctx.arc(effect.x + Math.cos(angle) * distance, effect.y + Math.sin(angle) * distance, 2.4 * (1 - age), 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.restore();
    }
    for (const group of gameState.predators) {
        const visibility = packVisibility(group);
        if (visibility === 0) continue;
        for (const member of group.members) {
            if (member.x < left - 60 || member.x > right + 60 || member.y < top - 60 || member.y > bottom + 60) continue;
            // Yunuslar düzenli aralıklarla nefes almak için yüzeye çıkar.
            const breath = member.breath % 7;
            const rise = breath < 1.1 ? Math.sin(breath / 1.1 * Math.PI) : 0;
            const attacking = group.state !== 'roam';
            ctx.save();
            if (rise > 0) {
                ctx.globalAlpha = rise * 0.7 * visibility;
                drawRing(member.x, member.y, 20 + breath * 22, '#e9fbff', 2);
            }
            ctx.globalAlpha = visibility * (attacking || camera.zoom < 0.3 ? 1 : 0.86 + rise * 0.14);
            ctx.translate(member.x, member.y);
            ctx.rotate(member.heading);
            const scale = 1.15 * (1 + rise * 0.14);
            ctx.scale(scale, scale);
            drawPredator(ctx, member.swim);
            ctx.restore();
        }
    }
}
