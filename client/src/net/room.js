// Denize açılma: tek oyunculu deniz, yeni oda ya da var olan oda.
import { startOnlineGame } from '../game/start.js';
import { readLastSea, rememberSea } from '../storage.js';
import {
    launchSubmitLabel, modeBackBtn, overlayModal, roomCode, roomError, roomSettings, startBtn
} from '../ui/dom.js';
import { session } from './session.js';

const roomName = document.getElementById('roomName');

function rejectField(field, message) {
    roomError.textContent = message;
    field.focus();
}

export function enterRoom(create) {
    const name = roomName.value.trim();
    if (!name) return rejectField(roomName, 'Tekne adını gir.');
    const code = roomCode.value.trim().toUpperCase();
    if (!create && !/^[A-Z2-9]{6}$/.test(code)) return rejectField(roomCode, 'Altı karakterli oda kodunu gir.');

    return enterSea({ create, code, name }, 'Odaya bağlanılıyor…');
}

export const enterSolo = () => enterSea({ solo: true }, 'Denize açılıyor…');

async function enterSea(options, progressLabel) {
    roomError.textContent = '';
    startBtn.disabled = modeBackBtn.disabled = roomSettings.disabled = true;
    launchSubmitLabel.textContent = progressLabel;
    try {
        await startOnlineGame(options);
        rememberSea(options.solo ? { solo: true } : { solo: false, code: session.invitationCode, name: options.name });
        // Davet bağlantısı kullanıldı; oyundan çıkınca katılma formu yeniden açılmasın.
        if (location.search) history.replaceState(null, '', location.pathname);
    } catch (error) {
        // Silinen odaya bir daha girilemez; "Devam et" tek oyunculuya döner.
        if (error.status === 404 && options.code === readLastSea()?.code) rememberSea({ solo: true, code: '' });
        roomError.textContent = error.gameInitialization || error.status ? error.message : 'Oyun sunucusuna bağlanılamadı. İnternetini kontrol edip tekrar dene.';
    } finally {
        startBtn.disabled = modeBackBtn.disabled = false;
        roomSettings.disabled = roomSettings.hidden;
        launchSubmitLabel.textContent = 'Denize Açıl';
        if (!overlayModal.hidden) startBtn.focus();
    }
}
