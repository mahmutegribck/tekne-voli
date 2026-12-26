// Oyunun bağlı olduğu deniz. Oyunda multiplayer, menünün arkasında localSession kullanılır; ikisi de aynı arayüzü sunar
// ve oyun kodu hangisinin açık olduğunu bilmeden çalışır:
//   enter(options, onJoin, getBoat, applyUpdate, getView), update(dt), now(), code, players, renderDelayMs,
//   command(type, args), inspect({ reserve, haul }), capture({ haul, points, closedAt }),
//   land({ closedAt, portion }), status, invitationCode, landedKg, leave()
// İstekleri session-link.js hazırlar; oturumlar yalnızca iletir: biri tarayıcıdaki motora, öteki sunucuya.
// Bütün kuralları oturum uygular; istemci ne istediğini bildirir. Her yanıt applyUpdate'e verilir, reddedilen istek
// oyuncuya gösterilecek iletiyi ve status alanını taşıyan bir hatadır.
// onJoin(room, resumed): resumed, kopan oturumun yerine aynı denize yeniden girildiğini bildirir.
// getView, ekranda görünen deniz alanını [sol, üst, sağ, alt] olarak, sahne örtülüyse null döndürür.
import { localSession } from './local-session.js';

export let session = localSession;

export function openSession(next) {
    session = next;
}
