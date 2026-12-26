// Ayarlardaki hesap bölümü. Hesap, misafir kaydını kullanıcı adı ve parolaya bağlar; başka cihazda aynı kayıtla oynanır.
import { multiplayer } from '../net/multiplayer.js';
import { getPlayerKey } from '../storage.js';

const form = document.getElementById('accountForm');
const info = document.getElementById('accountInfo');
const fields = document.getElementById('accountFields');
const username = document.getElementById('accountUsername');
const password = document.getElementById('accountPassword');
const logoutBtn = document.getElementById('logoutBtn');
const status = document.getElementById('accountStatus');

function render(name) {
    info.textContent = name ? `Giriş yapıldı: ${name}. Aynı hesapla başka cihazda da bu kayıtla oynarsın.`
        : 'Misafir oynuyorsun; tarayıcı verisi silinirse kaydın kaybolur. Hesap açarsan ilerlemen hesabına geçer. Var olan hesaba girersen bu cihazdaki misafir kaydı, çıkış yapana kadar bekler.';
    fields.hidden = Boolean(name);
    logoutBtn.hidden = !name;
}

async function request(action, credentials) {
    status.textContent = '';
    fields.disabled = logoutBtn.disabled = true;
    try {
        const name = await multiplayer.requestAccount(action, { playerKey: getPlayerKey(), ...credentials });
        password.value = '';
        // Oyuncu değişti; açık oyun, sayfa kapanırken kendi kaydına yazılır.
        if (action === 'login' || action === 'logout') location.reload();
        else render(name);
    } catch (error) {
        status.textContent = error.status ? error.message : 'Sunucuya ulaşılamadı. Tekrar dene.';
    } finally {
        fields.disabled = logoutBtn.disabled = false;
    }
}

export function showAccount() {
    fields.hidden = logoutBtn.hidden = true;
    info.textContent = '';
    return request('account');
}

form.addEventListener('submit', event => {
    event.preventDefault();
    void request(event.submitter?.value ?? 'login', { username: username.value, password: password.value });
});
logoutBtn.addEventListener('click', () => {
    if (window.confirm('Çıkış yaparsan bu hesaba dönmek için parolan gerekir. Parola sıfırlama yok. Çıkış yapılsın mı?')) void request('logout');
});
