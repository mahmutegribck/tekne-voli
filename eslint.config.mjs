import js from '@eslint/js';
import globals from 'globals';

const rules = {
    ...js.configs.recommended.rules,
    // Tekne adından denetim karakterleri bilerek temizlenir.
    'no-control-regex': 'off',
    'no-empty': ['error', { allowEmptyCatch: true }],
    'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none' }]
};
// index.html'in modüllerden önce yüklediği klasik betikler.
const classicScripts = {
    roomRules: 'readonly',
    reefRules: 'readonly',
    fishingService: 'readonly',
    createReserveRules: 'readonly',
    createRoomEngine: 'readonly',
    createDolphinRules: 'readonly',
    createAuctionRules: 'readonly',
    createCaptainRules: 'readonly',
    createPlayerRules: 'readonly',
    fishSchoolSizes: 'readonly'
};

export default [
    { ignores: ['dist/', 'shared/marmara_vector_data.js'] },
    {
        files: ['client/src/**/*.js'],
        languageOptions: { sourceType: 'module', globals: { ...globals.browser, ...classicScripts } },
        rules
    },
    {
        files: ['shared/*.js'],
        languageOptions: { sourceType: 'script', globals: { ...globals.browser, module: 'writable' } },
        // Bu betiklerin üst düzey adlarını başka dosyalar kullanır.
        rules: { ...rules, 'no-unused-vars': ['error', { vars: 'local', args: 'none', caughtErrors: 'none' }] }
    },
    { files: ['**/*.cjs'], languageOptions: { sourceType: 'commonjs', globals: globals.node }, rules },
    { files: ['*.mjs'], languageOptions: { sourceType: 'module', globals: globals.node }, rules }
];
