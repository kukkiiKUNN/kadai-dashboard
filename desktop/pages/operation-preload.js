const { contextBridge, ipcRenderer } = require("electron")
contextBridge.exposeInMainWorld("operation", {
  onFrame: (fn) => ipcRenderer.on("operation-frame", (_, frame) => fn(frame)),
  expand: (visible) => ipcRenderer.send("operation-preview", visible),
  stop: () => ipcRenderer.send("operation-stop"),
})
