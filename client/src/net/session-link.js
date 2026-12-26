// Bütün oturumların ortak istekleri. Oturum yalnızca isteğin nasıl iletildiğini belirler:
//   request(action, makeBody, { retry }) isteği iletir ve yanıtını receive'e verir. makeBody istek gönderilirken çalışır.
// İşlemlerin adları shared/room-engine.js içindeki actions ile aynıdır.
export function createSessionLink(request) {
    let getBoat = null;
    let applyUpdate = null;
    let sequence = 0;
    let knownStockRevision = -1;

    // Her istek teknenin o anki yerini de taşır.
    const send = (action, makeFields, options) => request(action, () => ({ ...getBoat(), ...makeFields() }), options);

    // Balık stokları yalnızca bilinenden yeniyse yeniden gönderilir.
    function acknowledgeStocks(data) {
        if (Array.isArray(data.fishStocks) && Number.isSafeInteger(data.stockRevision)) {
            knownStockRevision = Math.max(knownStockRevision, data.stockRevision);
        }
    }

    return {
        open(boat, update) {
            getBoat = boat;
            applyUpdate = update;
            knownStockRevision = -1;
        },
        acknowledgeStocks,
        receive(data) {
            applyUpdate(data);
            acknowledgeStocks(data);
            return data;
        },
        sync: () => send('sync', () => ({ stockRevision: knownStockRevision })),
        actions: {
            command: (type, args) => send('command', () => ({ sequence: ++sequence, type, args }), { retry: true }),
            // Yasak alandaki Sahil Güvenlik denetimi.
            inspect: request => send('patrol', () => request, { retry: true }),
            capture: haul => send('capture', () => haul, { retry: true }),
            land: haul => send('catch', () => ({ ...haul, sequence: ++sequence }), { retry: true })
        }
    };
}
