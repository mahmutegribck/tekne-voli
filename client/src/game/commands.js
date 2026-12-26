// Oyuncunun istediği işlemler. Koşulu ve sonucu oturum belirler; burada yalnızca istek gönderilir.
import { session } from '../net/session.js';
import { updateHud, updateUIState } from '../ui/hud.js';
import { showAchievements } from './logbook.js';

let pending = false;

// Sonucu, reddedilirse { error } döndürür. Önceki işlem sürerken basılan düğme yok sayılır ve null döner.
export async function sendCommand(type, args = {}) {
    if (pending) return null;
    pending = true;
    try {
        const result = await session.command(type, args);
        showAchievements(result.achievements);
        return result;
    } catch (error) {
        if (!error.status) console.error('İşlem tamamlanamadı.', error);
        return { error: error.status ? error.message : 'Sunucuya ulaşılamadı. Tekrar dene.' };
    } finally {
        pending = false;
        updateHud();
        updateUIState();
    }
}
