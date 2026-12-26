export const canvas = document.getElementById('gameCanvas');
export const ctx = canvas.getContext('2d');
export const actionBtn = document.getElementById('actionBtn');
export const lampBtn = document.getElementById('lampBtn');
export const cutNetBtn = document.getElementById('cutNetBtn');
export const catchReport = document.getElementById('catchReport');
export const refuelBtn = document.getElementById('refuelBtn');
export const rescueBtn = document.getElementById('rescueBtn');

export const portShopBtn = document.getElementById('portShopBtn');
export const iceHud = document.getElementById('iceHud');
export const iceShop = document.getElementById('iceShop');
export const shopModal = document.getElementById('shopModal');
export const yardShop = document.getElementById('yardShop');
export const fishMarket = document.getElementById('fishMarket');
export const coopShop = document.getElementById('coopShop');
export const coopStatus = document.getElementById('coopStatus');
export const marketStatus = document.getElementById('marketStatus');
export const auctionShop = document.getElementById('auctionShop');
export const orderShop = document.getElementById('orderShop');
export const orderHud = document.getElementById('orderHud');
export const distressHud = document.getElementById('distressHud');
export const towBtn = document.getElementById('towBtn');
export const marketBoard = document.getElementById('marketBoard');
export const returnToMarketBtn = document.getElementById('returnToMarketBtn');
export const marketAlert = document.getElementById('marketAlert');
export const reserveDialog = document.getElementById('reserveDialog');
export const settingsDialog = document.getElementById('settingsDialog');
export const captainDialog = document.getElementById('captainDialog');

export const overlayModal = document.getElementById('overlayModal');
export const gameView = document.getElementById('gameView');
export const startBtn = document.getElementById('startBtn');
export const voyagePanel = document.getElementById('voyagePanel');
export const modeBackBtn = document.getElementById('modeBackBtn');
export const launchSubmitLabel = document.getElementById('launchSubmitLabel');
export const roomSettings = document.getElementById('roomSettings');
export const roomCode = document.getElementById('roomCode');
export const roomError = document.getElementById('roomError');

export const personalHarbor = document.getElementById('personalHarbor');

export const fishGuideModal = document.getElementById('fishGuideModal');

// Ana menü sahneyi tamamen örter; liman ekranları ve balık rehberi bulanık, koyu bir perdeyle kapatır.
export const isSceneCovered = () => !overlayModal.hidden || !shopModal.classList.contains('hidden') || !fishGuideModal.classList.contains('hidden');
