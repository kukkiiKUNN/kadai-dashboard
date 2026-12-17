const { BrowserWindow, ipcMain, nativeImage, screen } = require("electron")
const { spawn } = require("node:child_process")
const { createInterface } = require("node:readline")
const path = require("node:path")
const { screenPoint, unobstructed } = require("./operation-events")

// Local, non-activating panels. Only the mini panel accepts clicks, and its
// only privileged command is to stop the request that owns it.
function panel(kind, width, height, signal) {
  const mini = kind === "mini"
  const win = new BrowserWindow({
    width,
    height,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    focusable: false,
    skipTaskbar: true,
    hasShadow: false,
    resizable: false,
    movable: mini,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    acceptFirstMouse: true,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, "pages", "operation-preload.js"),
    },
  })
  signal.addEventListener(
    "abort",
    () => {
      if (!win.isDestroyed()) win.destroy()
    },
    { once: true },
  )
  const wc = win.webContents
  wc.setWindowOpenHandler(() => ({ action: "deny" }))
  wc.on("will-navigate", (e) => e.preventDefault())
  win.setAlwaysOnTop(true, mini ? "floating" : "status")
  if (!mini) win.setIgnoreMouseEvents(true)
  if (process.platform === "darwin")
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true })
  let ready = false,
    data = null
  function render() {
    if (!ready || win.isDestroyed()) return
    if (!data) {
      win.hide()
      return
    }
    wc.send("operation-frame", data)
    if (!win.isVisible()) win.showInactive()
  }
  wc.once("did-finish-load", () => {
    ready = true
    render()
  })
  win.loadFile(path.join(__dirname, "pages", "operation.html"), { query: { kind } }).catch(() => {})
  return {
    wc,
    expand(visible) {
      if (!mini || win.isDestroyed()) return
      const bounds = win.getBounds()
      const h = visible ? height + 190 : height
      if (bounds.height === h) return
      const area = screen.getDisplayMatching(bounds).workArea
      const y = Math.max(area.y, Math.min(area.y + area.height - h, bounds.y + bounds.height - h))
      win.setBounds({ ...bounds, y, height: h })
    },
    hide() {
      data = null
      render()
    },
    show(value, x, y) {
      if (win.isDestroyed()) return
      if (!mini && data && value === data && win.getBounds().x === x && win.getBounds().y === y) return
      if (x != null && y != null) win.setBounds({ x, y, width, height })
      data = value
      render()
    },
  }
}

function createOperation(controller, helper = path.join(process.resourcesPath, "kadai-window-frame")) {
  const { signal } = controller
  let mini, badge, pointer, since, target, helperProcess, frame, shot, thumbnail, pendingShot, marker
  let badgeUntil = 0,
    blink,
    idle,
    expiry,
    stale
  function fromMini(e) {
    return e.sender === mini?.wc && e.senderFrame && e.senderFrame === e.sender.mainFrame
  }
  function expand(e, visible) {
    if (fromMini(e)) mini.expand(visible === true && !!thumbnail)
  }
  function stop(e) {
    if (fromMini(e)) controller.abort()
  }
  function hideMarker() {
    clearTimeout(blink)
    marker = null
    pointer?.hide()
  }
  function hideIndicators() {
    badgeUntil = 0
    clearTimeout(expiry)
    hideMarker()
    badge?.hide()
  }
  function reset() {
    clearTimeout(idle)
    clearTimeout(stale)
    hideIndicators()
    const proc = helperProcess
    helperProcess = null
    proc?.kill()
    target = frame = shot = pendingShot = thumbnail = null
  }
  signal.addEventListener(
    "abort",
    () => {
      ipcMain.removeListener("operation-stop", stop)
      ipcMain.removeListener("operation-preview", expand)
      reset()
    },
    { once: true },
  )

  function show(state, label, detail) {
    const data = { state, label, detail, name: target.name, since, thumbnail }
    if (!mini) {
      since = data.since = Date.now()
      const area = screen.getPrimaryDisplay().workArea
      mini = panel("mini", 312, 164, signal)
      ipcMain.on("operation-stop", stop)
      ipcMain.on("operation-preview", expand)
      mini.show(data, area.x + area.width - 332, area.y + area.height - 184)
    } else mini.show(data)
  }
  function paint() {
    if (!frame || !target || signal.aborted) return
    const { x, y, width } = frame
    if (unobstructed(frame, x + 83, y + 5, 94, 25) && width >= 185 && Date.now() < badgeUntil) {
      badge ??= panel("badge", 94, 25, signal)
      badge.show(true, x + 83, y + 5)
    } else badge?.hide()
    if (!marker) return
    const point = screenPoint(marker, shot, frame)
    if (!point || !unobstructed(frame, point.x, point.y, 1, 1)) {
      hideMarker()
      return
    }
    pointer ??= panel("pointer", 170, 80, signal)
    pointer.show(true, point.x - 18, point.y - 18)
  }
  function track(id) {
    if (helperProcess || process.platform !== "darwin" || !/^[\w-]+(?:\.[\w-]+)+$/.test(id)) return
    const proc = (helperProcess = spawn(helper, [id], { stdio: ["ignore", "pipe", "ignore"] }))
    const lost = () => {
      if (helperProcess !== proc) return
      frame = shot = pendingShot = null
      hideIndicators()
    }
    const close = () => {
      if (helperProcess !== proc) return
      clearTimeout(stale)
      lost()
      helperProcess = null
    }
    proc.on("error", close).on("close", close)
    createInterface({ input: proc.stdout }).on("line", (line) => {
      if (helperProcess !== proc || signal.aborted) return
      clearTimeout(stale)
      stale = setTimeout(lost, 850)
      const values = line.split(" ").map(Number)
      if (values.length < 5 || (values.length - 5) % 4 || !values.every(Number.isSafeInteger)) {
        lost()
        return
      }
      const [x, y, width, height, number, ...masks] = values
      if (frame && (frame.number !== number || frame.width !== width || frame.height !== height)) shot = null
      frame = { x, y, width, height, number, masks }
      if (pendingShot) {
        shot = { ...frame, ...pendingShot }
        pendingShot = null
      }
      try {
        paint()
      } catch {
        hideIndicators()
      }
    })
  }
  function preview(image) {
    thumbnail = shot = pendingShot = null
    const img = nativeImage.createFromBuffer(Buffer.from(image, "base64"))
    if (img.isEmpty()) return
    const { width, height } = img.getSize()
    const size = { pixelsX: width, pixelsY: height }
    if (frame) shot = { ...frame, ...size }
    else pendingShot = size
    thumbnail = img.resize(width > height ? { width: 564 } : { height: 356 }).toDataURL()
  }
  return (event) => {
    if (signal.aborted) return
    if (event.kind === "end") {
      if (event.id !== target?.id) return
      if (event.failed) {
        hideIndicators()
        show("denied", "失敗", "操作を完了できませんでした")
        return
      }
      if (event.image) {
        preview(event.image)
        show(target.kind, target.kind === "full" ? "フルアクセス" : "操作中", target.detail)
      }
      clearTimeout(idle)
      idle = setTimeout(() => show("idle", "待機中", "次の操作を確認しています"), 1300)
      return
    }
    if (event.id !== target?.id || ["pending", "denied"].includes(event.kind)) reset()
    target = event
    clearTimeout(idle)
    if (event.kind === "pending") return show("pending", "許可待ち", "許可するアプリを確認してください")
    if (event.kind === "denied") return show("denied", "拒否済み", "画面操作を許可しませんでした")
    if (!["allowed", "full"].includes(event.kind)) return
    show(event.kind, event.kind === "full" ? "フルアクセス" : "操作中", event.detail)
    track(event.id)
    clearTimeout(expiry)
    if (event.action !== "get_app_state") hideMarker()
    badgeUntil = Date.now() + 2400
    expiry = setTimeout(hideIndicators, 2400)
    if (event.point && shot && frame) {
      marker = event.point
      blink = setTimeout(hideMarker, 1250)
    }
    paint()
  }
}
module.exports = { createOperation }
