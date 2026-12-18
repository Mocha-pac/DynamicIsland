const { contextBridge, ipcRenderer, webUtils } = require('electron');

const on = (ch) => (fn) => ipcRenderer.on(ch, (_e, d) => fn(d));
const sendTo = (ch) => (...a) => ipcRenderer.send(ch, ...a);
const invoke = (ch) => (...a) => ipcRenderer.invoke(ch, ...a);

contextBridge.exposeInMainWorld('bridge', {
  rect: sendTo('rect'), force: sendTo('force'), wantFocus: sendTo('want-focus'), canFocus: sendTo('can-focus'),
  sys: sendTo('sys-cmd'), voice: sendTo('voice-cmd'), open: sendTo('robo-open'), openUrl: sendTo('open-url'),
  onHover: on('pointer'), onBlur: on('blur'), onMedia: on('media'), onSys: on('sys'), onStats: on('stats'),
  onNotification: on('notification'), onVoice: on('voice'), onSummon: on('robo-summon'),
  onSettingsChanged: on('settings-changed'), onClips: on('clips'),
  sp: invoke('sp'), onRadios: on('radios'), wifiList: invoke('wifi-list'), wifiConnect: invoke('wifi-connect'), openSettings: sendTo('open-settings'),
  onCc: on('cc'), onCcEvent: on('cc-event'), ccDecide: invoke('cc-decide'), ccReply: invoke('cc-reply'), ccRefresh: sendTo('cc-refresh'),

  storeGet: invoke('store-get'), storeSet: sendTo('store-set'),
  lyrics: invoke('lyrics'),
  clipCopy: sendTo('clip-copy'),

  filePath: (file) => webUtils.getPathForFile(file),
  shelfGet: invoke('shelf-get'), shelfAdd: invoke('shelf-add'), shelfRemove: invoke('shelf-remove'),
  shelfOpen: sendTo('shelf-open'), shelfReveal: sendTo('shelf-reveal'), shelfDrag: sendTo('shelf-drag'),

  settingsGet: invoke('settings-get'), settingsSet: invoke('settings-set'),
  startupGet: invoke('startup-get'), ollamaModels: invoke('ollama-models'),

  aiAvailable: invoke('ai-available'), aiSend: sendTo('ai-send'), aiStop: sendTo('ai-stop'),
  onAiDelta: on('ai-delta'), onAiDone: on('ai-done'), onAiError: on('ai-error'),
});
