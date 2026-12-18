// 課題ダッシュボード デスクトップアプリ（Windows / Mac）
// 画面はアプリの中で動かして、データは今までどおり Apps Script のサーバーとやりとりする。
// 画面(HTML)はサーバーからもらって保存しておくので、次からはすぐ開ける。
const electron = require("electron")
const { app, BaseWindow, WebContentsView, BrowserWindow, Menu, shell, dialog, session, protocol, ipcMain, Notification, clipboard } = electron
const path = require("path")
const fs = require("fs")
const crypto = require("crypto")
const server = require("./server")
const updater = require("./updater")
const { openCampus, closeCampus } = require("./campus")

const IS_MAC = process.platform === "darwin"
const BAR = 36 // 上のバーの高さ
const BG = "#0a0b0c"

let win = null // ウィンドウ
let bar = null // 上のバー
let view = null // ダッシュボードの画面
let loginWin = null
let boot = null // サーバーからもらった { kind, html, token, user }
let showing = "" // いま出している画面 "app" / "welcome" / "loading" / "offline"
let quitting = false
let newUi = false // 画面の新しい版が届いているか
let lastBootAt = 0 // サーバーに画面を確かめにいった時間
let update = null // 新しいアプリのバージョン情報
let updating = false

// ---------- 起動の記録（止まったときに、どこまで進んだか分かるように）----------
// 調べるとき用の切りかえ（ふだんは使わない）
//   KADAI_USERDATA=フォルダ  保存場所を変える
//   KADAI_SKIP_WIDEVINE=1    Spotify用の部品を待たない
//   KADAI_NO_MOCK_KEYCHAIN=1 キーチェーンの設定をしない
//   KADAI_NO_LOCK=1          2重起動のチェックをしない
if (process.env.KADAI_USERDATA) app.setPath("userData", process.env.KADAI_USERDATA)
let stepFirst = true
function step(text) {
  const line = new Date().toISOString().slice(11, 23) + " " + text
  console.log("[kadai] " + line)
  try {
    const file = path.join(app.getPath("userData"), "startup.log")
    if (stepFirst) fs.writeFileSync(file, line + "\n")
    else fs.appendFileSync(file, line + "\n")
    stepFirst = false
  } catch (e) {}
}
step("start " + app.getVersion() + " electron " + process.versions.electron + " " + process.platform + " " + process.arch)

// ---------- 起動前の準備 ----------
if (!process.env.KADAI_NO_LOCK && !app.requestSingleInstanceLock()) app.exit(0)
step("lock ok")

// Mac：アップデートのたびに「キーチェーンへのアクセス」を聞かれないようにする
if (IS_MAC && !process.env.KADAI_NO_MOCK_KEYCHAIN) app.commandLine.appendSwitch("use-mock-keychain")

// Googleのログインで「安全でないブラウザ」と言われないよう、ふつうのChromeとして名乗る
const chromeVer = (process.versions.chrome || "140.0.0.0").split(".")[0]
const chromeUA = IS_MAC
  ? "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/" + chromeVer + ".0.0.0 Safari/537.36"
  : "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/" + chromeVer + ".0.0.0 Safari/537.36"

if (!process.env.KADAI_NO_UA) app.userAgentFallback = chromeUA
step("ua ok")

// ダッシュボードの画面は kadai://app/ で出す（安全なページとして扱う）
if (!process.env.KADAI_NO_SCHEME) {
  protocol.registerSchemesAsPrivileged([{
    scheme: "kadai",
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true, codeCache: true }
  }])
}
step("scheme ok")

if (process.platform === "win32") app.setAppUserModelId("com.cookie.kadaidashboard")

// ---------- 保存ファイル ----------
function dataFile(name) {
  return path.join(app.getPath("userData"), name)
}
function readData(name) {
  try { return JSON.parse(fs.readFileSync(dataFile(name), "utf8")) } catch (e) { return null }
}
function writeData(name, value) {
  try { fs.writeFileSync(dataFile(name), JSON.stringify(value)) } catch (e) {}
}
function removeData(name) {
  try { fs.unlinkSync(dataFile(name)) } catch (e) {}
}

// 画面の「中身の版」。ユーザーごとの設定(CONFIG)は毎回かわるので外して比べる
function uiHash(html) {
  const body = String(html || "").replace(/let CONFIG = [\s\S]*?; \/\/ doGet/, "let CONFIG; // doGet")
  return crypto.createHash("md5").update(body).digest("hex")
}

// google.script.run のかわりを <head> の一番はじめに入れる
// Retain only a compressed template and small identity/hash in the main process.
// The on-disk startup file remains backward compatible.
function compactBoot(value) {
  if (!value?.html) return value
  const {html,...meta}=value
  return {...meta,owner:account(html),hash:uiHash(html),
    packed:require("node:zlib").deflateRawSync(html,{level:1})}
}
// ---------- ウィンドウ ----------
function makeWindow() {
  const saved = readData("window.json") || {}
  win = new BaseWindow({
    width: saved.width || 1280,
    height: saved.height || 820,
    x: saved.x,
    y: saved.y,
    minWidth: 420,
    minHeight: 520,
    title: "課題ダッシュボード",
    backgroundColor: BG,
    titleBarStyle: "hidden",
    trafficLightPosition: { x: 14, y: 12 },
    titleBarOverlay: IS_MAC ? false : { color: BG, symbolColor: "#c9cbd0", height: BAR }
  })
  if (saved.max) win.maximize()

  const prefs = { preload: path.join(__dirname, "preload.js"), contextIsolation: true, sandbox: true, spellcheck: false }
  bar = new WebContentsView({ webPreferences: prefs })
  bar.setBackgroundColor(BG)
  view = new WebContentsView({ webPreferences: prefs })
  view.setBackgroundColor(BG)
  win.contentView.addChildView(bar)
  win.contentView.addChildView(view)
  bar.webContents.loadFile(path.join(__dirname, "pages", "bar.html"), { query: { os: process.platform } })
  // バーが読みこみ直されても、いまの状態を送り直す
  bar.webContents.on("did-finish-load", () => {
    Object.keys(barNow).forEach((k) => bar.webContents.send(k, barNow[k]))
  })
  fit()
  win.on("resize", fit)
  win.on("maximize", fit)
  win.on("unmaximize", fit)
  win.on("enter-full-screen", fit)
  win.on("leave-full-screen", fit)
  // アプリに戻ってきた時、前に確かめてから5分以上たっていたら、新しい画面がないか確かめる
  win.on("focus", () => {
    if (!updating && Date.now() - lastBootAt > 5 * 60 * 1000) refreshBoot()
  })

  win.on("close", (e) => {
    stopCodex()
    const b = win.getNormalBounds()
    writeData("window.json", { x: b.x, y: b.y, width: b.width, height: b.height, max: win.isMaximized() })
    // Mac はウィンドウを閉じてもアプリは残す（Dockから戻せる）
    if (IS_MAC && !quitting) {
      e.preventDefault()
      win.hide()
    }
  })
  win.on("closed", () => {
    closeCampus()
    win = null
    bar = null
    view = null
  })

  watchView(view.webContents)
}

function fit() {
  if (!win) return
  const size = win.getContentBounds()
  const top = win.isFullScreen() ? 0 : BAR
  bar.setBounds({ x: 0, y: 0, width: size.width, height: top })
  view.setBounds({ x: 0, y: top, width: size.width, height: Math.max(0, size.height - top) })
}

const barNow = {} // バーに出している状態（バーが読みこまれたら送り直す）
function toBar(name, data) {
  barNow[name] = data
  if (bar && !bar.webContents.isDestroyed()) bar.webContents.send(name, data)
}
function toView(name, data) {
  if (view && !view.webContents.isDestroyed()) view.webContents.send(name, data)
}

// アプリに入っているページ（ログイン案内など）を出す
function showPage(name, message) {
  if (!view) return
  showing = name
  view.webContents.loadFile(path.join(__dirname, "pages", name + ".html"), { query: { msg: message || "" } })
}

// ダッシュボードの画面を出す
function showApp() {
  if (!view || !boot) return
  showing = "app"
  newUi = false
  toBar("newui", false)
  view.webContents.loadURL("kadai://app/")
  setTimeout(updateBadge, 9000)
}

// ---------- サーバーから画面をもらう ----------
let booting = null
function refreshBoot() {
  if (booting) return booting
  booting = (async () => {
    lastBootAt = Date.now()
    toBar("state", "sync")
    try {
      step("boot fetch")
      const got = await server.boot()
      step("boot fetched " + got.kind)
      const old = boot
      const changed = !old || old.kind !== got.kind || old.user !== got.user || old.hash !== uiHash(got.html)
      boot = compactBoot(got)
      writeData("boot.json", got)
      toBar("state", "ok")
      if (showing !== "app" || (old && old.user !== got.user) || got.kind !== "app") showApp()
      else if (changed) {
        // Keep the current renderer (including background AI jobs) until explicit reload or next launch.
        newUi = true
        toBar("newui", true)
      }
      return true
    } catch (err) {
      step("boot error " + err.code + " " + err.message)
      if (err.code === "LOGIN") {
        toBar("state", "login")
        if (showing !== "app") showPage("welcome")
        else openLogin()
      } else {
        toBar("state", err.code === "OFFLINE" ? "offline" : "error")
        // 前に保存した画面があればそれを出す。なければオフラインの案内
        if (showing !== "app") {
          if (boot?.packed) showApp()
          else showPage("offline", err.message)
        }
      }
      return false
    } finally {
      booting = null
    }
  })()
  return booting
}

// ---------- Googleログイン ----------
function openLogin(url) {
  if (loginWin) {
    loginWin.show()
    loginWin.focus()
    return
  }
  loginWin = new BrowserWindow({
    width: 500,
    height: 700,
    title: "Googleでログイン",
    backgroundColor: "#ffffff",
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, sandbox: true }
  })
  loginWin.loadURL(url || server.loginUrl())
  const check = async () => {
    if (!loginWin) return
    let host = ""
    try { host = new URL(loginWin.webContents.getURL()).host } catch (e) {}
    // Googleのログインが終わって Apps Script まで戻ってきたら、画面をもらってみる
    if (!/(^|\.)script\.google(usercontent)?\.com$|^localhost(:\d+)?$|^127\.0\.0\.1(:\d+)?$/.test(host)) return
    if (await refreshBoot()) {
      if (loginWin) loginWin.close()
    }
  }
  loginWin.webContents.on("did-finish-load", check)
  loginWin.webContents.on("did-navigate", () => setTimeout(check, 300))
  loginWin.webContents.setWindowOpenHandler(({ url }) => {
    // Googleの「権限を確認」の小さいウィンドウは、アプリの中で開く（外のブラウザだと別のアカウントになりがち）
    let host = ""
    try { host = new URL(url).host } catch (e) {}
    if (/^(accounts\.google\.com|script\.google\.com)$/.test(host)) {
      return {
        action: "allow",
        overrideBrowserWindowOptions: {
          width: 480, height: 640, title: "Googleの許可", autoHideMenuBar: true,
          backgroundColor: "#ffffff", webPreferences: { contextIsolation: true, sandbox: true }
        }
      }
    }
    if (/^https?:/i.test(url)) shell.openExternal(url)
    return { action: "deny" }
  })
  // 許可のウィンドウが閉じたら、許可できたか確かめる
  loginWin.webContents.on("did-create-window", (child) => {
    child.on("closed", () => {
      if (!loginWin) return
      setTimeout(async () => {
        if (!loginWin) return
        if (await refreshBoot()) { if (loginWin) loginWin.close() }
        else loginWin.webContents.reload()
      }, 800)
    })
  })
  loginWin.on("closed", () => {
    loginWin = null
  })
}

// Googleの権限を足すウィンドウ（サイトの「Googleの権限」から開く）。許可が終わるとGoogleが自分で閉じる
let authWin = null
function openAuth(url) {
  let host = ""
  try { host = new URL(url).host } catch (e) {}
  if (!/^(script\.google\.com|accounts\.google\.com)$/.test(host)) return
  if (authWin) { authWin.loadURL(url); authWin.focus(); return }
  authWin = new BrowserWindow({
    width: 500, height: 700, title: "Googleの権限", backgroundColor: "#ffffff", autoHideMenuBar: true,
    parent: win || undefined, webPreferences: { contextIsolation: true, sandbox: true }
  })
  authWin.loadURL(url)
  authWin.webContents.setWindowOpenHandler(({ url }) => {
    let h = ""
    try { h = new URL(url).host } catch (e) {}
    if (/^(accounts\.google\.com|script\.google\.com)$/.test(h)) {
      return { action: "allow", overrideBrowserWindowOptions: { width: 480, height: 640, autoHideMenuBar: true, backgroundColor: "#ffffff", webPreferences: { contextIsolation: true, sandbox: true } } }
    }
    if (/^https?:/i.test(url)) shell.openExternal(url)
    return { action: "deny" }
  })
  authWin.on("closed", () => {
    authWin = null
    // 画面に「もう一度確かめて」と知らせる
    if (view) view.webContents.send("auth-done")
  })
}

async function logout() {
  translationWindow?.close()
  stopCodex()
  // Google のクッキーと、この画面に保存していたものを消す
  await session.defaultSession.clearStorageData({ storages: ["cookies"] })
  await session.defaultSession.clearStorageData({ origin: "kadai://app", storages: ["localstorage", "indexdb", "cachestorage", "serviceworkers"] })
  boot = null
  server.setToken("")
  removeData("boot.json")
  app.setBadgeCount(0)
  showPage("welcome")
  toBar("state", "login")
}

// ---------- 画面の中のリンクやポップアップ ----------
const POPUP_OK = /^https:\/\/(accounts\.spotify\.com|accounts\.google\.com\/o\/oauth2|accounts\.google\.com\/signin\/oauth)/i

function handleLink(url) {
  if (/^https:\/\/accounts\.google\.com\/Logout/i.test(url)) {
    logout()
    return
  }
  if (/^https:\/\/accounts\.google\.com\/AccountChooser/i.test(url) || /[?&]authuser=\d/.test(url)) {
    // アカウントを変える：いったんログアウトしてからログイン画面
    logout().then(() => openLogin())
    return
  }
  if (/^(https?|mailto):/i.test(url)) shell.openExternal(url)
}

function watchView(wc) {
  wc.on("did-start-navigation", (details) => {
    if (details.isMainFrame && !details.isSameDocument) stopCodex()
  })
  wc.on("render-process-gone", stopCodex)
  wc.on("destroyed", stopCodex)
  wc.setWindowOpenHandler(({ url }) => {
    // Spotify や Gmail 連携のログインは、アプリの中の小さいウィンドウで開く
    if (url === "about:blank" || POPUP_OK.test(url)) {
      return {
        action: "allow",
        overrideBrowserWindowOptions: {
          width: 520,
          height: 720,
          autoHideMenuBar: true,
          backgroundColor: "#ffffff",
          webPreferences: { preload: undefined, contextIsolation: true, sandbox: true }
        }
      }
    }
    handleLink(url)
    return { action: "deny" }
  })
  wc.on("will-navigate", (e, url) => {
    if (url.startsWith("kadai://") || url.startsWith("file://")) return
    e.preventDefault()
    handleLink(url)
  })
  wc.on("did-fail-load", (e, code, desc, url, isMain) => {
    if (isMain && code !== -3 && url.startsWith("kadai://")) showPage("offline")
  })
  wc.on("render-process-gone", () => {
    if (showing === "app") setTimeout(showApp, 800)
  })
  wc.on("context-menu", (e, p) => rightMenu(wc, p))
}

// 右クリックメニュー（コピー・貼り付けなど）
function rightMenu(wc, p) {
  const items = []
  if (p.linkURL && /^https?:/i.test(p.linkURL)) {
    items.push({ label: "リンクをブラウザで開く", click: () => shell.openExternal(p.linkURL) })
    items.push({ label: "リンクをコピー", click: () => clipboard.writeText(p.linkURL) })
    items.push({ type: "separator" })
  }
  if (p.mediaType === "image" && p.srcURL) {
    items.push({ label: "画像をコピー", click: () => wc.copyImageAt(p.x, p.y) })
    items.push({ type: "separator" })
  }
  if (p.isEditable) {
    items.push({ label: "切り取り", role: "cut", enabled: p.editFlags.canCut })
    items.push({ label: "コピー", role: "copy", enabled: p.editFlags.canCopy })
    items.push({ label: "貼り付け", role: "paste", enabled: p.editFlags.canPaste })
    items.push({ label: "すべて選択", role: "selectAll" })
  } else if (p.selectionText) {
    items.push({ label: "コピー", role: "copy" })
  }
  while (items.length && items[items.length - 1].type === "separator") items.pop()
  if (items.length && win) Menu.buildFromTemplate(items).popup()
}

// 再読み込み：shift付きならサーバーから画面をもらい直してから
async function reloadApp(fresh) {
  if (showing !== "app") return refreshBoot()
  if (!view) return
  const busy = await view.webContents.executeJavaScript(
    'Boolean((typeof AI !== "undefined" && AI.busy) || document.querySelector(".kd-run:not(.finished)"))'
  ).catch(() => true)
  if (busy || currentCodex) {
    dialog.showMessageBox(win, {message:"AIの回答が終わってから再読み込みしてください。"})
    return
  }
  if (fresh || newUi) {
    if (fresh) { await refreshBoot(); return reloadApp(false) }
    showApp()
  } else if (view) {
    view.webContents.reload()
  }
}

// ---------- ダウンロード ----------
function setupDownloads(ses) {
  ses.on("will-download", (e, item) => {
    const folder = app.getPath("downloads")
    const name = item.getFilename() || "download"
    const ext = path.extname(name)
    const base = path.basename(name, ext)
    let file = path.join(folder, name)
    for (let i = 1; fs.existsSync(file); i++) file = path.join(folder, base + " (" + i + ")" + ext)
    item.setSavePath(file)
    item.once("done", (ev, state) => {
      if (state !== "completed") return
      const note = new Notification({ title: "ダウンロードしました", body: path.basename(file), silent: true })
      note.on("click", () => shell.showItemInFolder(file))
      note.show()
    })
  })
}

// ---------- Dock の数字（未提出の数）----------
async function updateBadge() {
  if (!view || showing !== "app") return
  try {
    const n = await view.webContents.executeJavaScript(
      "(function(){var e=document.querySelector('.mg-navlink[data-mg=\"go:tasks\"] em');return e?parseInt(e.textContent,10)||0:-1})()"
    )
    if (n >= 0) app.setBadgeCount(n)
  } catch (e) {}
}

// ---------- アプリのアップデート ----------
let checkingUpdate = null
async function checkUpdate(byHand) {
  if (updating) return
  // 自動確認と手動確認が重なったら、同じ結果で一度だけ案内する。
  if (checkingUpdate) {
    if (byHand) checkingUpdate.manual = true
    return
  }
  const request = { manual: byHand }
  checkingUpdate = request
  try {
    const latest = await updater.check()
    if (request !== checkingUpdate || updating) return
    update = latest
    toBar("update", update ? { state: "ready", ver: update.ver } : { state: "none" })
    if (request.manual) {
      if (update) await startUpdate()
      else await dialog.showMessageBox(win, { type: "info", message: "最新のバージョンです", detail: "いまのバージョン: " + app.getVersion(), buttons: ["OK"] })
    }
  } catch (err) {
    if (request === checkingUpdate && request.manual) {
      await dialog.showMessageBox(win, { type: "warning", message: "アップデートを確認できませんでした", detail: err.message, buttons: ["OK"] })
    }
  } finally {
    if (request === checkingUpdate) checkingUpdate = null
  }
}

async function startUpdate() {
  if (!update || updating) return
  // ダイアログを開く前に対象を固定し、遅れて届く別の確認結果は破棄する。
  const candidate = update
  checkingUpdate = null
  updating = true
  try {
    const ask = await dialog.showMessageBox(win, {
      type: "info",
      message: "新しいバージョン " + candidate.ver + " があります",
      detail: (candidate.notes ? candidate.notes.slice(0, 600) + "\n\n" : "") + "更新すると、アプリが一度閉じて自動でもう一度開きます。",
      buttons: ["今すぐ更新", "あとで"],
      defaultId: 0,
      cancelId: 1
    })
    if (ask.response !== 0) return
    const file = await updater.download(candidate, (pct) => {
      toBar("update", { state: "loading", pct: pct })
      if (win) win.setProgressBar(pct / 100)
    })
    toBar("update", { state: "installing" })
    updater.install(file)
    quitting = true
    app.quit()
  } catch (err) {
    if (win) win.setProgressBar(-1)
    toBar("update", { state: "ready", ver: candidate.ver })
    const r = await dialog.showMessageBox(win, {
      type: "warning",
      message: "アップデートできませんでした",
      detail: err.message + "\n\nGitHub のページから入れ直すこともできます。",
      buttons: ["ページを開く", "閉じる"],
      defaultId: 0,
      cancelId: 1
    })
    if (r.response === 0) shell.openExternal(candidate.page || updater.RELEASES_PAGE)
  } finally {
    if (!quitting) updating = false
  }
}

// ---------- メニュー ----------
function makeMenu() {
  const appItems = [
    { label: "課題ダッシュボードについて", role: "about" },
    { label: "アップデートを確認…", click: () => checkUpdate(true) },
    { label: "Codexの操作を停止", accelerator: "CmdOrCtrl+Shift+.", click: stopCodex },
    { label: "Googleの許可を確認…", click: () => openLogin(server.EXEC_URL + "?app=1") },
    { type: "separator" },
    { label: "ログアウト", click: () => logout() }
  ]
  const template = [
    IS_MAC
      ? { label: "課題ダッシュボード", submenu: appItems.concat([{ type: "separator" }, { role: "hide", label: "課題ダッシュボードを隠す" }, { role: "hideOthers", label: "ほかを隠す" }, { role: "unhide", label: "すべてを表示" }, { type: "separator" }, { role: "quit", label: "課題ダッシュボードを終了" }]) }
      : { label: "ファイル", submenu: appItems.slice(1).concat([{ type: "separator" }, { role: "quit", label: "終了" }]) },
    {
      label: "編集",
      submenu: [
        { role: "undo", label: "取り消す" },
        { role: "redo", label: "やり直す" },
        { type: "separator" },
        { role: "cut", label: "切り取り" },
        { role: "copy", label: "コピー" },
        { role: "paste", label: "貼り付け" },
        { role: "selectAll", label: "すべて選択" }
      ]
    },
    {
      label: "表示",
      submenu: [
        { label: "キャンパスマップ", click: openCampus },
        { type: "separator" },
        { label: "再読み込み", accelerator: "CmdOrCtrl+R", click: () => reloadApp(false) },
        { label: "画面をサーバーから読み直す", accelerator: "CmdOrCtrl+Shift+R", click: () => reloadApp(true) },
        { type: "separator" },
        { label: "大きく", accelerator: "CmdOrCtrl+Plus", click: () => zoom(0.5) },
        { label: "小さく", accelerator: "CmdOrCtrl+-", click: () => zoom(-0.5) },
        { label: "元の大きさ", accelerator: "CmdOrCtrl+0", click: () => zoom(0) },
        { type: "separator" },
        { role: "togglefullscreen", label: "フルスクリーン" },
        { label: "開発者ツール", accelerator: IS_MAC ? "Alt+Cmd+I" : "Ctrl+Shift+I", click: () => view && view.webContents.toggleDevTools() }
      ]
    },
    { role: "windowMenu", label: "ウインドウ" }
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

function zoom(step) {
  if (!view) return
  const wc = view.webContents
  wc.setZoomLevel(step === 0 ? 0 : Math.max(-3, Math.min(4, wc.getZoomLevel() + step)))
}

// ---------- バーやページからの合図 ----------
function fromOurPage(e) {
  const url = e.senderFrame ? e.senderFrame.url : ""
  return url.startsWith("file://")
}

const {account,archive,expireTrash} = require("./conversations")
// Late responses from a prefetch must not re-create a deleted archive.
const historyReads = new Map()
const historyFor = () => archive(app.getPath("userData"),boot?.owner || account(boot?.html))
const saveWarning = "会話ファイルを更新できませんでした。PCの空き容量と保存権限をご確認ください。"
ipcMain.handle("chat-bin",async (event,action,id)=>{
  if (!fromApp(event)) return {ok:false}
  try {
    const store=historyFor()
    const list=store.trash()
    if (action==="list") return {ok:true,list}
    const item=list.find(c=>c.id===id)
    if (!item) return {ok:false,msg:"保存期間を過ぎたか、すでに削除されています"}
    if (action==="purge") {
      const answer=await dialog.showMessageBox(win,{type:"warning",buttons:["キャンセル","このPCから完全に削除"],
        defaultId:0,cancelId:0,message:"「"+item.name+"」をこのPCのごみ箱から完全に削除しますか？",
        detail:"この操作は取り消せません。サーバーや他の端末に残るコピーは対象外です。"})
      if (answer.response!==1 || !fromApp(event)) return {ok:false}
      store.purge(id)
      return {ok:true}
    }
    if (action==="restore") {
      const result=await server.call("aiNewChat",[item.name,item.mode])
      const data=result?.v
      if (!result.ok || !data?.ok || !fromApp(event)) return {ok:false,msg:data?.msg || "接続と会話の上限を確認してください"}
      if (!store.restore(id,data.id)) throw Error()
      store.index(data.chats)
      await store.prime(data.chats)
      return data
    }
  } catch { return {ok:false,msg:"ごみ箱を処理できませんでした。接続と保存先を確認してください"} }
})
ipcMain.handle("chat-reveal", (event,id) => {
  if (!fromApp(event)) return false
  try {
    const file = historyFor().file(id)
    if (!fs.existsSync(file)) return false
    shell.showItemInFolder(file)
    return true
  } catch { return false }
})
ipcMain.handle("rpc", async (e, fn, args) => {
  const url = e.senderFrame ? e.senderFrame.url : ""
  if (!url.startsWith("kadai://app/")) return { ok: false, msg: "許可されていない呼び出しです" }
  try {
    const local = fromApp(e) && ["aiGetChats","aiRename","aiSetMode","aiNewChat","uxRestoreDeleted","aiGetChat","aiChat","aiCliStart","aiDelChat"].includes(fn)
    const store = local && historyFor()
    let key
    if (store && fn === "aiGetChat") {
      try { key = store.file(args[0]) } catch { /* Keep server access without a local identity. */ }
    }
    const token = key && Symbol()
    if (key) historyReads.set(key,token)
    let response
    try {
      if (store && fn === "aiChat") args[6] = crypto.randomUUID()
      // Preserve remote-only conversations even when deleted before warming.
      if (store && fn==="aiDelChat" && !fs.existsSync(store.file(args[0]))) {
        const fresh=await server.call("aiGetChat",[args[0]])
        if (!fresh.ok || !fresh.v?.ok || !fromApp(e)) return {ok:false,msg:"履歴を保存できないため削除を保留しました"}
        store.sync(args[0],fresh.v.msgs)
      }
      response = await server.call(String(fn), Array.isArray(args) ? args : [])
      if (store && !fromApp(e)) return {ok:false,msg:"アカウントが切り替わりました"}
      if (key && historyReads.get(key)!==token) return {ok:false,msg:"会話が変更されました"}
    } finally {
      if (key && historyReads.get(key)===token) historyReads.delete(key)
    }
    const value = response?.v
    if (store && response.ok && value?.ok) {
      const id = args[0]
      try {
        if (fn === "aiNewChat") store.sync(value.id,[])
        if (fn === "aiGetChats" && Array.isArray(value.chats)) await store.prime(value.chats)
        if (fn === "aiDelChat") {
          historyReads.delete(store.file(id))
          store.recycle(id)
        }
        if (fn === "uxRestoreDeleted" && id==="chat" && value.id) store.restore(value.id)
        if (Array.isArray(value.chats)) store.index(value.chats)
        if (fn === "aiGetChat") value.msgs = store.sync(id, value.msgs)
        if (fn === "aiCliStart") value.past = store.sync(id, value.past || []).slice(-8).map(m=>({r:m.r,t:m.t.slice(0,10000)}))
        if (fn === "aiChat" && value.synced===false) value.localWarning="サーバーの履歴を更新できませんでした。PCの会話ファイルをご確認ください"
        if (fn === "aiChat") store.append(id,"Gemini",String(args[1] || (args[2]?.length ? "画像を添付" : "")),value.text,args[6])
      } catch { value.localWarning = saveWarning }
    }
    return response
  } catch (err) {
    if (err.code === "LOGIN") openLogin()
    if (err.code === "OFFLINE") {
      toBar("state","offline")
      if (fromApp(e) && (fn==="aiGetChats" || fn==="aiGetChat")) {
        try {
          const store=historyFor(), chats=store.index()
          if (fn==="aiGetChats" && chats.length) {
            await store.prime(chats)
            for (const chat of chats) chat.offline=true
            return {ok:true,v:{ok:true,offline:true,chats,max:chats.length}}
          }
          if (fn==="aiGetChat" && chats.some(c=>c.id===args[0]) && fs.existsSync(store.file(args[0])))
            return {ok:true,v:{ok:true,offline:true,msgs:store.load(args[0])}}
        } catch {}
      }
    }
    return { ok: false, code: err.code || "ERR", msg: err.message }
  }
})

ipcMain.handle("info", (e) => ({ version: app.getVersion(), os: process.platform }))

// The dashboard can open the translator. Only its isolated local page
// may request translations or update the OS credential.
let translationWindow=null
const {translator,credentialStore}=require("./translate")
const translateRequest=translator(credentialStore(electron))
ipcMain.on("open-translation",e=>{
  if(!fromApp(e))return
  if(translationWindow && !translationWindow.isDestroyed()){
    if(translationWindow.isMinimized())translationWindow.restore()
    translationWindow.show()
    translationWindow.focus()
    return
  }
  const w=new BrowserWindow({width:944,height:660,minWidth:420,minHeight:530,backgroundColor:"#111315",
    autoHideMenuBar:true,webPreferences:{preload:path.join(__dirname,"pages/translate-preload.js"),contextIsolation:true,sandbox:true,spellcheck:false,nodeIntegration:false}})
  translationWindow=w
  w.on("closed",()=>{if(translationWindow===w)translationWindow=null})
  w.webContents.setWindowOpenHandler(()=>({action:"deny"}))
  w.webContents.on("will-navigate",ev=>ev.preventDefault())
  w.loadFile(path.join(__dirname,"pages/translate.html"))
})
ipcMain.handle("translation-private",(e,op,data)=>{
  const wc=translationWindow?.webContents
  if(!wc || e.sender!==wc || e.senderFrame!==wc.mainFrame ||
     e.senderFrame.url!==require("node:url").pathToFileURL(path.join(__dirname,"pages/translate.html")).href)
    return {error:"翻訳画面から操作してください。"}
  return translateRequest(op,data)
})

// アプリ版だけの AI（Claude Code / Codex）。ダッシュボードの画面からだけ呼べる
const cli = require("./cli")
function fromApp(e) {
  return !!e.senderFrame && e.senderFrame === e.sender.mainFrame &&
    e.sender === view?.webContents && e.senderFrame.url.startsWith("kadai://app/")
}
ipcMain.on("open-auth", (e, url) => { if (fromApp(e)) openAuth(String(url || "")) })
const accounts = require("./accounts").createAccounts({
  findOne: cli.findOne, getPath: cli.getPath,
  read: () => readData("ai-counts.json"),
  write: value => writeData("ai-counts.json", value),
  async confirm(name, action) {
    if (!win || win.isDestroyed()) return false
    const login = action === "login"
    const verb = login ? "ログイン" : "ログアウト"
    const result = await dialog.showMessageBox(win, {
      type: login ? "question" : "warning", title: "課題ダッシュボード",
      message: name + (login ? " にログインしますか？" : " からログアウトしますか？"),
      detail: (login ? "公式のログイン画面がブラウザで開きます。" : "このPCで同じCLIを使っているほかのアプリにも影響します。") +
        " 課題ダッシュボードのGoogleアカウントは変わりません。",
      buttons: ["キャンセル", verb], cancelId: 0, defaultId: 0, noLink: true
    })
    return result.response === 1
  }
})
ipcMain.handle("cli-status", (e, tool) => fromApp(e) ? accounts.status(tool) : null)
ipcMain.handle("cli-account", (e, tool, action) => fromApp(e) ? accounts.change(tool, action) : {ok:false})
ipcMain.handle("cli-list", async e => {
  if (!fromApp(e)) return []
  const tools = ["codex", "claude"]
  const list = await Promise.all(tools.map(t => accounts.status(t)))
  return tools.filter((_,i) => list[i].state === "ready")
})
ipcMain.handle("pc-privacy", async (e, key) => {
  if (!fromApp(e) || !IS_MAC || typeof key !== "string") return false
  const sections = { files: "Privacy_FilesAndFolders", disk: "Privacy_AllFiles", control: "Privacy_Accessibility" }
  if (!Object.hasOwn(sections, key)) return false
  try {
    await shell.openExternal("x-apple.systempreferences:com.apple.settings.PrivacySecurity.extension?" + sections[key])
    return true
  } catch { return false }
})
ipcMain.handle("pc-locate", e => {
  if (fromApp(e) && IS_MAC) shell.showItemInFolder(path.resolve(process.execPath, "../../.."))
})
let currentCodex = null
function stopCodex() { currentCodex?.abort() }
ipcMain.on("codex-stop", e => { if (fromApp(e)) stopCodex() })

function accessFor(e, controller, mode) {
  const { signal } = controller
  const active = () => !signal.aborted && currentCodex === controller && win && !win.isDestroyed() && fromApp(e)
  return {
    mode, signal,
    activity: mode === "off" ? undefined : require("./operation").createOperation(controller),
    status(state, name) {
      if (active()) toView("codex-access", { state, name })
    },
    async confirm(target, full) {
      if (!active()) return "deny"
      const buttons = ["許可しない", "このアプリを許可"]
      if (full) buttons.push("今回だけフルアクセス")
      const detail = [target.id === target.name ? "" : target.id,
        "Codexがこのアプリの画面を読み、クリックや入力などを行えます。画面上の情報はCodexに送られる場合があります。",
        full ? "フルアクセスでは、この依頼中、ほかのアプリへの通常のアクセス申請も自動で許可します。終了または停止で解除されます。" :
          "許可は今回の依頼が終わるまでです。心当たりがない場合は拒否してください。"
      ].filter(Boolean).join("\n\n")
      // Only the local Electron dialog can grant access. No renderer IPC grants it.
      const choice = await dialog.showMessageBox(win, {
        title: "課題ダッシュボード  ·  Codex", type: full ? "warning" : "question",
        message: "「" + target.name + "」の画面操作を許可しますか？",
        detail, buttons, defaultId: 0, cancelId: 0, noLink: true, signal
      })
      if (!active()) return "deny"
      if (choice.response === 2 && full) return "full"
      return choice.response === 1 ? "allow" : "deny"
    }
  }
}
ipcMain.handle("cli-ask", async (e, req, screenMode) => {
  if (!fromApp(e)) return { ok: false, msg: "許可されていない呼び出しです" }
  let controller = null
  if (req?.tool === "codex") {
    if (currentCodex) return { ok: false, msg: "進行中のCodexの依頼を停止してから送信してください。" }
    currentCodex = controller = new AbortController()
  }
  try {
    // Check the actual CLI again before creating any files or starting inference.
    const store = historyFor()
    const result = await accounts.withAccount(req?.tool, exe => {
      if (!fromApp(e) || controller?.signal.aborted) return {ok:false, msg:"依頼を中止しました。"}
      let workDir = null
      if (req.work) {
        workDir = folder.where("AIの制作物", req.work)
        fs.mkdirSync(workDir, { recursive: true })
      }
      const mode = ["ask", "full"].includes(screenMode) ? screenMode : "off"
      const access = controller ? accessFor(e,controller,mode) : {}
      const overlay = access.activity
      access.progress = text => {
        if (fromApp(e) && typeof text === "string") toView("chat-progress",{id:req.runId,text:text.slice(0,360)})
      }
      if (overlay) access.activity = event => {
        overlay(event)
        if (event.kind === "end") access.progress(event.failed ? "操作を完了できませんでした" : "操作が完了しました")
        else if (event.name) access.progress(event.name + " · " +
          (event.kind === "pending" ? "操作の許可待ち" : event.kind === "denied" ? "操作を拒否しました" : event.detail || "操作中"))
      }
      return cli.ask(req, workDir, access, exe)
    })
    if (result?.ok && req.chat) {
      result.turnId=crypto.randomUUID()
      try { store.append(req.chat,req.tool === "codex" ? "Codex" : "Claude Code",req.question,result.text,result.turnId) }
      catch { result.localWarning = saveWarning }
    }
    return result
  } catch (err) { return { ok: false, msg: "うまく動かなかったよ：" + err.message } }
  finally {
    if (controller && controller === currentCodex) {
      controller.abort()
      currentCodex = null
    }
  }
})

// アプリ専用フォルダ（書類/課題ダッシュボード）
const folder = require("./folder").make({
  docs: app.getPath("documents"),
  settingsFile: path.join(app.getPath("userData"), "folder.json"),
  trash: (p) => shell.trashItem(p)
})
// 呼び出しを1つの形にまとめる（失敗したら { ok:false, msg }）
function folderCall(name, fn) {
  ipcMain.handle(name, async (e, req) => {
    if (!fromApp(e)) return { ok: false, msg: "許可されていない呼び出しです" }
    try { return { ok: true, v: await fn(req || {}) } } catch (err) { return { ok: false, msg: err.message } }
  })
}
folderCall("folder-location", () => folder.root())
folderCall("folder-info", () => folder.info())
folderCall("folder-save", (req) => folder.save(req))
folderCall("folder-load", (req) => folder.load(req))
folderCall("folder-list", (req) => folder.list(req))
folderCall("folder-remove", (req) => folder.remove(req))
// Finder / エクスプローラーで見せる
folderCall("folder-show", async (req) => {
  const full = req.part ? folder.where(req.part, req.name || "") : folder.ensure()
  if (fs.existsSync(full) && fs.statSync(full).isFile()) shell.showItemInFolder(full)
  else await shell.openPath(full)
  return true
})
// ファイルをそのパソコンのアプリで開く
folderCall("folder-open", async (req) => {
  const err = await shell.openPath(folder.where(req.part, req.name))
  if (err) throw new Error(err)
  return true
})
// 場所を変える（今のファイルはそのまま残る）
folderCall("folder-move", async () => {
  const r = await dialog.showOpenDialog(win, { title: "課題ダッシュボードのフォルダを置く場所", properties: ["openDirectory", "createDirectory"] })
  if (r.canceled || !r.filePaths[0]) return null
  return folder.setRoot(path.join(r.filePaths[0], "課題ダッシュボード"))
})

ipcMain.on("open-campus", (e) => {
  if (!e.senderFrame || e.senderFrame !== e.sender.mainFrame) return
  if ((e.sender === bar?.webContents && fromOurPage(e)) ||
      (e.sender === view?.webContents && e.senderFrame.url.startsWith("kadai://app/"))) openCampus()
})

ipcMain.on("shell", (e, what) => {
  if (!fromOurPage(e)) return
  if (what === "login") openLogin()
  if (what === "retry") refreshBoot()
  if (what === "reload") reloadApp(false)
  if (what === "fresh") reloadApp(true)
  if (what === "newui") reloadApp(false)
  if (what === "update") startUpdate()
})

// ---------- 起動 ----------
app.on("second-instance", () => {
  if (!win) return
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
})

app.on("activate", () => {
  if (win) win.show()
})

app.on("before-quit", () => {
  quitting = true
  stopCodex()
})

app.on("window-all-closed", () => {
  if (!IS_MAC) app.quit()
})

step("script end")
app.whenReady().then(async () => {
  step("ready")
  app.setAboutPanelOptions({ applicationName: "課題ダッシュボード", applicationVersion: app.getVersion(), copyright: "Cookie" })

  // kadai://app/ で保存しておいた画面を返す
  protocol.handle("kadai", async (req) => {
    const url = new URL(req.url)
    if (url.host === "app" && (url.pathname === "/" || url.pathname === "/index.html")) {
      const current = boot
      const page = await require("./page-render").renderPage(current?.packed)
      if (!boot || boot.user !== current?.user || boot.kind !== current?.kind) return new Response(null,{status:409})
      return new Response(page, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } })
    }
    return new Response("not found", { status: 404 })
  })

  // 画面からの許可のお願い（マイク・通知など）。ダッシュボードの画面だけ全部OK
  session.defaultSession.setPermissionRequestHandler((wc, perm, done, details) => {
    const from = (details && details.requestingUrl) || wc.getURL()
    if (from.startsWith("kadai://")) return done(true)
    done(["fullscreen", "clipboard-sanitized-write", "mediaKeySystem"].includes(perm))
  })
  setupDownloads(session.defaultSession)
  step("session ok")
  makeMenu()
  step("menu ok")
  makeWindow()
  step("window ok")

  boot = compactBoot(readData("boot.json"))
  const sweep=()=>expireTrash(app.getPath("userData")).catch(()=>{})
  sweep()
  setInterval(sweep,3600000).unref()
  if (boot && boot.token) server.setToken(boot.token)
  showPage("loading")

  // 保護された音楽(Spotify)を鳴らす部品の準備。はじめての起動のときはダウンロードがある
  if (electron.components && !process.env.KADAI_SKIP_WIDEVINE) {
    step("widevine wait")
    try {
      await Promise.race([electron.components.whenReady(), new Promise((ok) => setTimeout(ok, 20000))])
      step("widevine ok")
    } catch (e) {
      step("widevine error " + (e && e.message))
    }
  }

  if (boot?.packed) showApp()
  step("boot start")
  refreshBoot().then((ok) => step("boot done " + ok))

  setInterval(() => {
    if (!updating) refreshBoot()
  }, 2 * 60 * 60 * 1000)
  setInterval(updateBadge, 60 * 1000)
  setTimeout(() => checkUpdate(false), 8000)
  setInterval(() => checkUpdate(false), 6 * 60 * 60 * 1000)
})
