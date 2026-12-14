const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("appAPI", {
  savePptx: (payload) => ipcRenderer.invoke("save-pptx", payload),
  saveExportFile: (payload) => ipcRenderer.invoke("save-export-file", payload),
  choosePngFolder: () => ipcRenderer.invoke("choose-png-folder"),
  writeExportImage: (payload) => ipcRenderer.invoke("write-export-image", payload),
  finishPngExport: (token) => ipcRenderer.invoke("finish-png-export", token),
  beginPdfExport: (payload) => ipcRenderer.invoke("begin-pdf-export", payload),
  writePdfPage: (payload) => ipcRenderer.invoke("write-pdf-page", payload),
  finishPdfExport: (token) => ipcRenderer.invoke("finish-pdf-export", token),
  cancelPdfExport: (token) => ipcRenderer.invoke("cancel-pdf-export", token),
  searchLyrics: (title) => ipcRenderer.invoke("search-lyrics", title),
  importPptScore: () => ipcRenderer.invoke("import-ppt-score"),
  checkUpdates: () => ipcRenderer.invoke("check-updates"),
  downloadUpdate: () => ipcRenderer.invoke("download-update"),
  scheduleUpdate: (payload) => ipcRenderer.invoke("schedule-update", payload),
  getUpdateNotes: () => ipcRenderer.invoke("get-update-notes"),
  onUpdateAvailable: (callback) => ipcRenderer.on("update-available", (event,data)=>callback(data)),
  onUpdateProgress: (callback) => ipcRenderer.on("update-progress", (event,data)=>callback(data)),
  onUpdateStatus: (callback) => ipcRenderer.on("update-status", (event,data)=>callback(data))
});
