// 画面とアプリ本体(main.js)をつなぐ係
const { contextBridge, ipcRenderer } = require("electron")

const openCampus = () => ipcRenderer.send("open-campus")

if (location.protocol === "kadai:" && location.host === "app") {
  contextBridge.exposeInMainWorld("kadaiApp", {
    openCampus,
    call: (fn, args) => ipcRenderer.invoke("rpc", fn, args),
    // Googleの権限を足す画面をアプリの中で開く。終わったら onAuthDone が呼ばれる
    openAuth: (url) => ipcRenderer.send("open-auth", url),
    onAuthDone: (fn) => ipcRenderer.on("auth-done", () => fn()),
    // アプリ専用フォルダ（書類/課題ダッシュボード）
    folder: {
      info: () => ipcRenderer.invoke("folder-info"),
      save: (req) => ipcRenderer.invoke("folder-save", req),
      load: (req) => ipcRenderer.invoke("folder-load", req),
      list: (req) => ipcRenderer.invoke("folder-list", req),
      remove: (req) => ipcRenderer.invoke("folder-remove", req),
      show: (req) => ipcRenderer.invoke("folder-show", req),
      open: (req) => ipcRenderer.invoke("folder-open", req),
      move: () => ipcRenderer.invoke("folder-move")
    },
    // このパソコンの Claude Code / Codex
    cli: {
      list: () => ipcRenderer.invoke("cli-list"),
      ask: (req) => ipcRenderer.invoke("cli-ask", req)
    }
  })
} else if (location.protocol === "file:") {
  // アプリに入っている画面（タイトルバー・ログイン案内・オフライン）
  contextBridge.exposeInMainWorld("kadaiShell", {
    openCampus,
    login: () => ipcRenderer.send("shell", "login"),
    retry: () => ipcRenderer.send("shell", "retry"),
    reload: (fresh) => ipcRenderer.send("shell", fresh ? "fresh" : "reload"),
    update: () => ipcRenderer.send("shell", "update"),
    useNewUi: () => ipcRenderer.send("shell", "newui"),
    info: () => ipcRenderer.invoke("info"),
    on: (name, fn) => ipcRenderer.on(name, (e, data) => fn(data))
  })
}
