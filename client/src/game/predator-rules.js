// Yunusların arayüzde görünen bilgileri. Saldırıyı oturum yürütür: shared/dolphin-rules.js.
import { playerRules } from './rules.js';

export const dolphinRules = createDolphinRules({ config: playerRules.config, roomRules });

export const PREDATORS = {
    yunus: {
        name: 'Yunus', attackText: 'Yunuslar ağdaki balığa daldı!', description: 'Ağdaki balığı kapar, az yırtar · 3–7’li gezer',
        color: '#67e8f9', ...roomRules.predatorPacks.yunus, attackSpeed: playerRules.config.dolphins.speed
    }
};

export const { attackRange } = dolphinRules;
