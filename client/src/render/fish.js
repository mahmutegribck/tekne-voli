export const fishStyles = {
    palamut: { l: 10, w: 3.7, back: '#487b9b', side: '#c6d9e2', fin: '#456b83', stripes: true },
    torik: { l: 11, w: 4.3, back: '#263e62', side: '#afc5d4', fin: '#304c6b', stripes: true },
    lufer: { l: 9, w: 3.4, back: '#418071', side: '#d6e2d7', fin: '#60877a' },
    sardalya: { l: 8, w: 2.7, back: '#718b71', side: '#e2e4d3', fin: '#a9ae92', spots: true },
    hamsi: { l: 8.5, w: 1.9, back: '#496b82', side: '#cbd9dc', fin: '#879da6' }
};

export function drawFish(ctx, typeKey) {
    // Türlere özgü üstten görünüm: sivri gövde, çatallı kuyruk ve sırt deseni.
    const shape = fishStyles[typeKey] || fishStyles.palamut;
    const L = shape.l, W = shape.w;
    ctx.fillStyle = shape.fin;
    ctx.beginPath();
    ctx.moveTo(-L * 0.72, 0);
    ctx.lineTo(-L * 1.28, -W * 0.95);
    ctx.lineTo(-L * 1.12, 0);
    ctx.lineTo(-L * 1.28, W * 0.95);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(L * 0.1, -W * 0.7);
    ctx.lineTo(-L * 0.35, -W * 1.4);
    ctx.lineTo(-L * 0.1, -W * 0.55);
    ctx.moveTo(L * 0.1, W * 0.7);
    ctx.lineTo(-L * 0.35, W * 1.4);
    ctx.lineTo(-L * 0.1, W * 0.55);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(L, 0);
    ctx.bezierCurveTo(L * 0.65, -W * 0.8, -L * 0.35, -W * 1.2, -L * 0.85, 0);
    ctx.bezierCurveTo(-L * 0.35, W * 1.2, L * 0.65, W * 0.8, L, 0);
    ctx.closePath();
    ctx.fillStyle = shape.side;
    ctx.fill();
    ctx.strokeStyle = shape.fin;
    ctx.lineWidth = 0.45;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(L * 0.85, 0);
    ctx.bezierCurveTo(L * 0.35, -W * 0.48, -L * 0.45, -W * 0.55, -L * 0.8, 0);
    ctx.bezierCurveTo(-L * 0.45, W * 0.55, L * 0.35, W * 0.48, L * 0.85, 0);
    ctx.fillStyle = shape.back;
    ctx.fill();
    if (shape.stripes) {
        ctx.strokeStyle = 'rgba(15, 38, 56, 0.7)';
        ctx.lineWidth = 0.7;
        for (let i = -3; i <= 2; i++) {
            const x = i * L * 0.18;
            ctx.beginPath();
            ctx.moveTo(x - L * 0.08, -W * 0.58);
            ctx.lineTo(x + L * 0.08, W * 0.58);
            ctx.stroke();
        }
    } else if (shape.spots) {
        ctx.fillStyle = '#315e67';
        for (let i = 0; i < 4; i++) {
            ctx.beginPath();
            ctx.arc(L * (0.3 - i * 0.18), -W * 0.65, 0.35, 0, Math.PI * 2);
            ctx.fill();
        }
    }
    ctx.fillStyle = '#102b38';
    ctx.beginPath();
    ctx.arc(L * 0.68, -W * 0.35, 0.45, 0, Math.PI * 2);
    ctx.arc(L * 0.68, W * 0.35, 0.45, 0, Math.PI * 2);
    ctx.fill();
}
