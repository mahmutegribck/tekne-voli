import { ensureAudio } from '../core/sound.js';
import { enterRoom, enterSolo } from '../net/room.js';
import { modeBackBtn, roomCode, roomError, roomSettings, startBtn } from './dom.js';
import { preferLandscape } from './orientation.js';
import { readLastSea } from '../storage.js';

const modeMenu = document.getElementById('modeMenu');
const modeSettings = document.getElementById('modeSettings');
const modeTitle = document.getElementById('modeTitle');
const soloModeBtn = document.getElementById('soloModeBtn');
const multiModeBtn = document.getElementById('multiModeBtn');
const launchForm = document.getElementById('launchForm');
const soloHelp = document.getElementById('soloHelp');
const joinRoomChoice = document.getElementById('joinRoomChoice');
const continueBtn = document.getElementById('continueBtn');
const lastSea = readLastSea();

function openModeSettings(isMultiplayer) {
    preferLandscape();
    modeTitle.textContent = isMultiplayer ? 'Çok Oyuncu' : 'Tek Oyuncu';
    soloHelp.hidden = isMultiplayer;
    roomSettings.hidden = roomSettings.disabled = !isMultiplayer;
    modeMenu.hidden = true;
    modeSettings.hidden = false;
    modeTitle.focus();
}

// Son oynanan deniz tek dokunuşla açılır; giremezse aynı form nedenini gösterir.
if (lastSea) {
    document.getElementById('roomName').value = lastSea.name ?? '';
    roomCode.value = lastSea.code ?? '';
    document.getElementById('continueSea').textContent = lastSea.solo ? 'Tek oyuncu' : `Oda ${lastSea.code}`;
    continueBtn.hidden = false;
}
continueBtn.addEventListener('click', () => {
    openModeSettings(!lastSea.solo);
    if (!lastSea.solo) {
        joinRoomChoice.checked = true;
        roomCode.hidden = false;
    }
    launchForm.requestSubmit();
});

// Davet bağlantısı (?oda=KOD) katılma formunu kodla açar.
const invitation = new URLSearchParams(location.search).get('oda')?.trim().toUpperCase();
if (/^[A-Z2-9]{6}$/.test(invitation ?? '')) {
    openModeSettings(true);
    joinRoomChoice.checked = true;
    roomCode.hidden = false;
    roomCode.value = invitation;
}

soloModeBtn.addEventListener('click', () => openModeSettings(false));
multiModeBtn.addEventListener('click', () => openModeSettings(true));
modeBackBtn.addEventListener('click', () => {
    const previousMode = roomSettings.hidden ? soloModeBtn : multiModeBtn;
    modeSettings.hidden = true;
    modeMenu.hidden = false;
    roomError.textContent = '';
    previousMode.focus();
});
roomSettings.addEventListener('change', event => {
    if (event.target.name !== 'roomAction') return;
    roomCode.hidden = !joinRoomChoice.checked;
    roomError.textContent = '';
});

launchForm.addEventListener('submit', event => {
    event.preventDefault();
    if (startBtn.disabled || modeSettings.hidden) return;
    preferLandscape();
    ensureAudio();
    if (!roomSettings.hidden) void enterRoom(!joinRoomChoice.checked);
    else void enterSolo();
});
