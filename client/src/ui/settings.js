import { resetJoystick } from '../core/input.js';
import { gameState } from '../core/state.js';
import { multiplayer } from '../net/multiplayer.js';
import { getPlayerKey } from '../storage.js';
import { showAccount } from './account.js';
import { settingsDialog } from './dom.js';

const settingsCloseBtn = document.getElementById('settingsCloseBtn');
const resetProgressBtn = document.getElementById('resetProgressBtn');
const resetProgressScope = document.getElementById('resetProgressScope');
const resetProgressStatus = document.getElementById('resetProgressStatus');

function openSettings() {
    resetJoystick();
    resetProgressStatus.textContent = '';
    settingsDialog.showModal();
    void showAccount();
}
document.getElementById('menuSettingsBtn').addEventListener('click', openSettings);
document.getElementById('gameSettingsBtn').addEventListener('click', openSettings);
settingsCloseBtn.addEventListener('click', () => settingsDialog.close());
settingsDialog.addEventListener('cancel', event => {
    if (resetProgressBtn.disabled) event.preventDefault();
});
resetProgressBtn.addEventListener('click', async () => {
    if (!window.confirm(`${resetProgressScope.textContent} Bu işlem geri alınamaz. Kaydı sıfırlamak istiyor musun?`)) return;
    resetProgressBtn.disabled = settingsCloseBtn.disabled = true;
    resetProgressStatus.textContent = '';
    try {
        await multiplayer.resetProgress(getPlayerKey());
        gameState.mode = 'MENU';
        location.reload();
    } catch (error) {
        resetProgressStatus.textContent = error.status ? error.message : 'Kayıt sıfırlanamadı. Tekrar dene.';
        resetProgressBtn.disabled = settingsCloseBtn.disabled = false;
    }
});
