// Oyuncu kuralları: oyunda sunucu uygular; tarayıcı gösterim ve tahmin için kullanır.
// Arayüz aynı kuralları yalnızca fiyat, sınır ve tahmin göstermek için okur; durumu değiştirmez.
import config from '../../../shared/game-config.json' with { type: 'json' };

export const playerRules = createPlayerRules({ config, roomRules, captainRules: createCaptainRules({ config }) });
export const auctionRules = createAuctionRules({ playerRules });
