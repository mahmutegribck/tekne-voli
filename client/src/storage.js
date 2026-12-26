// Tarayıcı depolamasına erişim. Depolama kapalıyken sessizce varsayılana dönülür.
export const SOUND_PREFERENCE = 'tekneVoliSoundEnabled';
export const VOLUME_PREFERENCES = { engine: 'tekneVoliEngineVolume', ambience: 'tekneVoliAmbienceVolume', effects: 'tekneVoliEffectsVolume' };
export const FRAME_RATE_PREFERENCE = 'tekneVoliFrameRate';
export const LAYOUT_PREFERENCE = 'tekneVoliControlLayout';
export const LESSONS_PREFERENCE = 'tekneVoliLessons';
// Kaptan ekranının kendiliğinden açıldığı son gün.
export const CAPTAIN_DAY_PREFERENCE = 'tekneVoliCaptainDay';
const LAST_SEA_PREFERENCE = 'tekneVoliLastSea';

export function readPreference(key) {
    try { return localStorage.getItem(key); } catch { return null; }
}

export function writePreference(key, value) {
    try { localStorage.setItem(key, value); } catch { /* Tercih yalnızca bu oturumda geçerli olur. */ }
}

// Son girilen deniz: { solo, code, name }. Tek oyunculuya geçince de son odanın kodu ve tekne adı kalır. Hiç oynanmadıysa null.
export function readLastSea() {
    try { return JSON.parse(readPreference(LAST_SEA_PREFERENCE)); } catch { return null; }
}
export const rememberSea = sea => writePreference(LAST_SEA_PREFERENCE, JSON.stringify({ ...readLastSea(), ...sea }));

// Oyuncuyu sunucuya tanıtan gizli anahtar; ilerlemesi buna bağlıdır. Depolama kapalıysa sayfa açık kaldıkça geçerlidir.
const PLAYER_KEY = 'tekneVoliPlayerKey';
let playerKey = null;
export function getPlayerKey() {
    playerKey ??= readPreference(PLAYER_KEY);
    if (!/^[a-f0-9]{48}$/.test(playerKey ?? '')) {
        playerKey = Array.from(crypto.getRandomValues(new Uint8Array(24)), byte => byte.toString(16).padStart(2, '0')).join('');
        writePreference(PLAYER_KEY, playerKey);
    }
    return playerKey;
}
