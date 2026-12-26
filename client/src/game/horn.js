// Teknenin düdüğü. Kendi düdüğümüz hemen çalar; odadakilerinki oturumdan gelir, uzaklığa ve yöne göre duyulur.
import { boat } from '../core/entities.js';
import { ensureAudio, sfx } from '../core/sound.js';
import { gameState, playerState } from '../core/state.js';
import { playerRules } from './rules.js';
import { session } from '../net/session.js';

const { gapMs, range } = playerRules.config.horn;
const heardAt = new Map(); // oyuncu kimliği -> duyulan son düdüğün zamanı
let readyAt = 0;

export function soundHorn() {
    const now = performance.now();
    if (gameState.mode !== 'PLAYING' || now < readyAt) return;
    readyAt = now + gapMs;
    ensureAudio();
    sfx.horn(playerState.boatLengthMeters);
    // sendCommand kullanılmaz: düdük, süren bir alışverişi ya da ağ işlemini bekletmemelidir.
    if (session.invitationCode) session.command('horn', {}).catch(error => console.error('Düdük odaya iletilemedi.', error));
}

export function updateHorns() {
    for (const { id, x, y, length, horn } of session.players) {
        if (!horn || heardAt.get(id) === horn) continue;
        heardAt.set(id, horn);
        const dx = x - boat.x, distance = Math.hypot(dx, y - boat.y);
        if (distance >= range) continue;
        sfx.horn(length, { loudness: (1 - distance / range) ** 1.5, pan: dx / Math.max(distance, 400) * 0.8 });
    }
}

const hornBtn = document.getElementById('hornBtn');
// Düğme odağı alırsa yön tuşları ve Boşluk tekneye ulaşmaz.
hornBtn.addEventListener('mousedown', event => event.preventDefault());
hornBtn.addEventListener('click', soundHorn);
