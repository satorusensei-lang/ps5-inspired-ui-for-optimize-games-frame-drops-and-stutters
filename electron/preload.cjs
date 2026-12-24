const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  isDesktop: true,
  launchGame: (data) => ipcRenderer.invoke('game:launch', data),
  closeGame: (data) => ipcRenderer.invoke('game:close', data),
  discoverMediaApps: (forceRefresh) => ipcRenderer.invoke('media:discover', forceRefresh),
  launchMediaApp: (data) => ipcRenderer.invoke('media:launch', data),
  focusMediaApp: () => ipcRenderer.invoke('media:focus'),
  closeMediaApp: () => ipcRenderer.invoke('media:close'),
  getNowPlaying: () => ipcRenderer.invoke('media:now-playing'),
  sendMediaControl: (action) => ipcRenderer.invoke('media:control', action),
  mediaInput: (data) => ipcRenderer.invoke('media:input', data),
  killPid: (pid) => ipcRenderer.invoke('app:kill-pid', pid),
  minimizeWindow: () => ipcRenderer.invoke('window:minimize'),
  restoreWindow: () => ipcRenderer.invoke('window:restore'),
  focusRunningGame: (data) => ipcRenderer.invoke('game:focus-running', data),
  maximizeWindow: () => ipcRenderer.invoke('window:maximize'),
  toggleFullscreen: () => ipcRenderer.invoke('window:toggle-fullscreen'),
  isFullscreen: () => ipcRenderer.invoke('window:is-fullscreen'),
  setDisplayMode: (mode) => ipcRenderer.invoke('window:set-display-mode', mode),
  getBoostStatus: (opts) => ipcRenderer.invoke('boost:get-status', opts),
  getHardwareProfile: () => ipcRenderer.invoke('hardware:get-profile'),
  getPerformancePlan: (opts) => ipcRenderer.invoke('hardware:get-plan', opts),
  getHardwareAudit: (opts) => ipcRenderer.invoke('hardware:get-audit', opts),
  setHardwareOptIns: (ids) => ipcRenderer.invoke('hardware:set-opt-ins', ids),
  enableGameBoost: (opts) => ipcRenderer.invoke('boost:enable', opts),
  disableGameBoost: (opts) => ipcRenderer.invoke('boost:disable', opts),
  closeWindow: () => ipcRenderer.invoke('window:close'),
  rebootApp: () => ipcRenderer.invoke('app:reboot'),
  enterRestModePower: () => ipcRenderer.invoke('rest:enter'),
  exitRestModePower: () => ipcRenderer.invoke('rest:exit'),
  openExternal: (url) => ipcRenderer.invoke('shell:open-external', url),
  getSystemInfo: () => ipcRenderer.invoke('system:get-info'),
  checkForUpdates: (opts) => ipcRenderer.invoke('updates:check', opts),
  markUpdateSeen: (version) => ipcRenderer.invoke('updates:mark-seen', version),
  markWhatsNewSeen: (version) => ipcRenderer.invoke('updates:mark-whats-new-seen', version),
  getWhatsNew: (version) => ipcRenderer.invoke('updates:get-whats-new', version),
  downloadUpdate: (opts) => ipcRenderer.invoke('updates:download', opts),
  cancelUpdateDownload: () => ipcRenderer.invoke('updates:cancel-download'),
  installUpdateAndRestart: (opts) => ipcRenderer.invoke('updates:install-and-restart', opts),
  syncAllStores: () => ipcRenderer.invoke('library:sync-all-stores'),
  syncRealtimeStats: (games, opts) => ipcRenderer.invoke('stores:sync-realtime-stats', games, opts),
  syncNow: () => ipcRenderer.invoke('steam:sync-now'),
  getSteamSyncDiagnostics: () => ipcRenderer.invoke('steam:get-sync-diagnostics'),
  resyncSteamAccount: () => ipcRenderer.invoke('steam:resync-account'),
  refreshSteamFavorites: () => ipcRenderer.invoke('steam:refresh-favorites'),
  refreshSteamArtwork: () => ipcRenderer.invoke('steam:refresh-artwork'),
  repairSteamConnection: () => ipcRenderer.invoke('steam:repair-connection'),
  syncStore: (store) => ipcRenderer.invoke('library:sync-store', store),
  repairLibrary: () => ipcRenderer.invoke('library:repair'),
  clearInvalidEntries: () => ipcRenderer.invoke('library:clear-invalid'),
  cacheArtwork: (data) => ipcRenderer.invoke('game:cache-artwork', data),
  getSteamAppDetails: (appId) => ipcRenderer.invoke('steam:get-appdetails', appId),
  getSteamDownloads: () => ipcRenderer.invoke('steam:get-downloads'),
  resumeSteamDownload: (appId) => ipcRenderer.invoke('steam:resume-download', appId),
  pauseSteamDownload: (appId) => ipcRenderer.invoke('steam:pause-download', appId),
  saveCustomArtwork: (data) => ipcRenderer.invoke('game:save-custom-artwork', data),
  restoreDefaultArtwork: (gameId) => ipcRenderer.invoke('game:restore-default-artwork', gameId),
  loadPersistentLibrary: () => ipcRenderer.invoke('library:get-all'),
  savePersistentGame: (game) => ipcRenderer.invoke('library:save-game', game),
  loadPersistentSettings: () => ipcRenderer.invoke('settings:load'),
  savePersistentSettings: (settings) => ipcRenderer.invoke('settings:save', settings),
  getWifiNetworks: () => ipcRenderer.invoke('system:get-wifi-networks'),
  getBluetoothDevices: () => ipcRenderer.invoke('system:get-bluetooth-devices'),
  openBluetoothSettings: () => ipcRenderer.invoke('system:open-bluetooth-settings'),
  getStorageDrives: () => ipcRenderer.invoke('system:get-storage-drives'),
  getScreenshots: () => ipcRenderer.invoke('media:list-screenshots'),
  detectInstalledMediaApps: () => ipcRenderer.invoke('media:detect-installed'),
  detectInstalledStores: () => ipcRenderer.invoke('stores:detect-installed'),
  launchStoreApp: (storeId) => ipcRenderer.invoke('stores:launch-store', storeId),
  getControllerStatus: () => ipcRenderer.invoke('system:get-controller-status'),
  getDiscordStatus: () => ipcRenderer.invoke('discord:get-status'),
  openDiscord: () => ipcRenderer.invoke('discord:open'),
  getDiscordConfigStatus: () => ipcRenderer.invoke('discord:get-config-status'),
  setDiscordConfig: (cfg) => ipcRenderer.invoke('discord:set-config', cfg),
  getDiscordFriends: () => ipcRenderer.invoke('discord:get-friends'),
  getSteamApiKeyStatus: () => ipcRenderer.invoke('steam:get-api-key-status'),
  setSteamApiKey: (key) => ipcRenderer.invoke('steam:set-api-key', key),
  getSteamFriends: (opts) => ipcRenderer.invoke('steam:get-friends', opts),
  openWindowsNetworkSettings: () => ipcRenderer.invoke('system:open-network-settings'),
  openWindowsGraphicsSettings: () => ipcRenderer.invoke('system:open-graphics-settings'),
  browseLocalImage: () => ipcRenderer.invoke('dialog:browse-image'),
  onSteamDownloadsUpdate: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('steam:downloads-updated', handler);
    return () => ipcRenderer.removeListener('steam:downloads-updated', handler);
  },
  onSteamLibraryChanged: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('steam:library-changed', handler);
    return () => ipcRenderer.removeListener('steam:library-changed', handler);
  },
  onSteamArtworkUpdated: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('steam:artwork-updated', handler);
    return () => ipcRenderer.removeListener('steam:artwork-updated', handler);
  },
  onFullscreenChange: (callback) => {
    ipcRenderer.on('window:fullscreen-changed', (_event, isFullscreen) => callback(isFullscreen));
  },
  onGameProcessExited: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('game:process-exited', handler);
    return () => ipcRenderer.removeListener('game:process-exited', handler);
  },
  onGameLaunchReady: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('game:launch-ready', handler);
    return () => ipcRenderer.removeListener('game:launch-ready', handler);
  },
  onGameLaunchStatus: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('game:launch-status', handler);
    return () => ipcRenderer.removeListener('game:launch-status', handler);
  },
  onBoostStateChanged: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('boost:state-changed', handler);
    return () => ipcRenderer.removeListener('boost:state-changed', handler);
  },
  onUpdateAvailable: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('updates:available', handler);
    return () => ipcRenderer.removeListener('updates:available', handler);
  },
  onWhatsNew: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('updates:whats-new', handler);
    return () => ipcRenderer.removeListener('updates:whats-new', handler);
  },
  onUpdateDownloadProgress: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('updates:download-progress', handler);
    return () => ipcRenderer.removeListener('updates:download-progress', handler);
  },
  onDiscordFriendsUpdated: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('discord:friends-updated', handler);
    return () => ipcRenderer.removeListener('discord:friends-updated', handler);
  },
  onWindowIdleState: (callback) => {
    const handler = (_event, isIdle) => callback(isIdle);
    ipcRenderer.on('window:idle-state', handler);
    return () => ipcRenderer.removeListener('window:idle-state', handler);
  }
});
