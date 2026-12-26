// Açık oturumun göstergesi ve oyundan çıkış; bütün modlarda aynıdır.
import { gameState } from '../core/state.js';
import { session } from '../net/session.js';

const hud = document.getElementById('roomHud');
const codeBox = document.getElementById('roomCodeBox');
const code = document.getElementById('roomLabel');
const status = document.getElementById('roomStatus');

// Her karede çağrılır; sayfa yalnızca değişiklikte güncellenir.
export function renderSessionHud() {
    const hidden = gameState.mode !== 'PLAYING';
    if (hud.classList.contains('hidden') !== hidden) hud.classList.toggle('hidden', hidden);
    if (hidden) return;
    const { invitationCode } = session;
    codeBox.hidden = !invitationCode;
    if (code.textContent !== (invitationCode ?? '')) code.textContent = invitationCode ?? '';
    if (status.textContent !== session.status) status.textContent = session.status;
}

document.getElementById('leaveRoomBtn').addEventListener('click', () => {
    gameState.mode = 'MENU';
    session.leave();
    location.reload();
});
