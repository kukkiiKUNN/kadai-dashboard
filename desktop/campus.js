// キャンパスマップはログイン前でも開ける。Web版と同じファイルをアプリ内から読み込む。
const { app, BrowserWindow, dialog, session } = require("electron")
const path = require("path")
const fs = require("fs/promises")

const URL_MAP = "kadai://campus/index.html?desktop=1"
const FILES = new Map([
  ["/index.html", "text/html; charset=utf-8"],
  ["/app.js", "text/javascript; charset=utf-8"],
  ["/engine.js", "text/javascript; charset=utf-8"],
  ["/style.css", "text/css; charset=utf-8"],
  ["/nabari.glb", "model/gltf-binary"],
  ["/map.webp", "image/webp"],
  ["/THIRD_PARTY.txt", "text/plain; charset=utf-8"]
])
// MeshoptDecoder は同梱の WebAssembly で GLB を展開する。
const POLICY = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; " +
  "img-src 'self' data: blob:; connect-src 'self' blob: data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"

let mapWindow = null
let mapSession = null

async function serveMap(request) {
  const url = new URL(request.url)
  const type = FILES.get(url.pathname)
  if (url.host !== "campus" || !type || request.method !== "GET") return new Response(null, { status: 404 })
  const dir = app.isPackaged ? process.resourcesPath : path.dirname(__dirname)
  const bytes = await fs.readFile(path.join(dir, "campus", url.pathname.slice(1)))
  return new Response(bytes, { headers: {
    "Content-Type": type,
    "Content-Length": String(bytes.length),
    "Content-Security-Policy": POLICY,
    "X-Content-Type-Options": "nosniff"
  } })
}

function openCampus() {
  if (mapWindow) {
    if (mapWindow.isMinimized()) mapWindow.restore()
    mapWindow.show()
    mapWindow.focus()
    return
  }
  if (!mapSession) {
    // ダッシュボードのセッション・権限・preload を共有しない。
    mapSession = session.fromPartition("campus")
    mapSession.protocol.handle("kadai", serveMap)
    mapSession.setPermissionRequestHandler((_wc, _permission, done) => done(false))
    mapSession.setPermissionCheckHandler(() => false)
  }
  const win = mapWindow = new BrowserWindow({
    title: "キャンパスマップ",
    width: 1140,
    height: 780,
    minWidth: 380,
    minHeight: 480,
    autoHideMenuBar: true,
    backgroundColor: "#101216",
    webPreferences: { session: mapSession, contextIsolation: true, sandbox: true, nodeIntegration: false }
  })
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }))
  win.webContents.on("will-navigate", (event) => event.preventDefault())
  win.on("closed", () => { mapWindow = null })
  win.loadURL(URL_MAP).catch(() => {
    if (win.isDestroyed()) return
    win.close()
    dialog.showErrorBox("キャンパスマップを開けませんでした", "アプリを最新版に更新してから、もう一度お試しください。")
  })
}

function closeCampus() {
  if (mapWindow) mapWindow.close()
}

module.exports = { openCampus, closeCampus }
