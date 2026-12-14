const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("appAPI", {
  savePptx: (payload) => ipcRenderer.invoke("save-pptx", payload),
  searchLyrics: (title) => ipcRenderer.invoke("search-lyrics", title),
  importPptScore: () => ipcRenderer.invoke("import-ppt-score"),
  checkUpdates: () => ipcRenderer.invoke("check-updates"),
  scheduleUpdate: (payload) => ipcRenderer.invoke("schedule-update", payload),
  getUpdateNotes: () => ipcRenderer.invoke("get-update-notes"),
  onUpdateAvailable: (callback) => ipcRenderer.on("update-available", (event,data)=>callback(data)),
  onUpdateProgress: (callback) => ipcRenderer.on("update-progress", (event,data)=>callback(data)),
  onUpdateStatus: (callback) => ipcRenderer.on("update-status", (event,data)=>callback(data))
});
