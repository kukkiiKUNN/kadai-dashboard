// 画面とアプリ本体(main.js)をつなぐ係
const { contextBridge, ipcRenderer } = require("electron")

const openCampus = () => ipcRenderer.send("open-campus")

if (location.protocol === "kadai:" && location.host === "app") {
  contextBridge.exposeInMainWorld("kadaiApp", {
    openCampus,
    openTranslation: () => ipcRenderer.send("open-translation"),
    chatBin: (action,id) => ipcRenderer.invoke("chat-bin",action,id),
    revealChat: id => ipcRenderer.invoke("chat-reveal",id),
    onProgress: fn => { ipcRenderer.on("chat-progress", (_,data) => fn(data)) },
    call: (fn, args) => ipcRenderer.invoke("rpc", fn, args),
    // Googleの権限を足す画面をアプリの中で開く。終わったら onAuthDone が呼ばれる
    openAuth: (url) => ipcRenderer.send("open-auth", url),
    onAuthDone: (fn) => ipcRenderer.on("auth-done", () => fn()),
    // アプリ専用フォルダ（書類/課題ダッシュボード）
    macPrivacy: process.platform === "darwin" ? {
      open: key => ipcRenderer.invoke("pc-privacy",key),
      locate: () => ipcRenderer.invoke("pc-locate")
    } : null,
    folder: {
      location: () => ipcRenderer.invoke("folder-location"),
      info: () => ipcRenderer.invoke("folder-info"),
      save: (req) => ipcRenderer.invoke("folder-save", req),
      load: (req) => ipcRenderer.invoke("folder-load", req),
      list: (req) => ipcRenderer.invoke("folder-list", req),
      remove: (req) => ipcRenderer.invoke("folder-remove", req),
      show: (req) => ipcRenderer.invoke("folder-show", req),
      open: (req) => ipcRenderer.invoke("folder-open", req),
      move: () => ipcRenderer.invoke("folder-move"),
    },
    // このパソコンの Claude Code / Codex
    cli: {
      status: tool => ipcRenderer.invoke("cli-status",tool),
      account: (tool, action) => ipcRenderer.invoke("cli-account",tool,action),
      list: () => ipcRenderer.invoke("cli-list"),
      ask: screenControls(),
    },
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
    on: (name, fn) => ipcRenderer.on(name, (e, data) => fn(data)),
  })
}

// Keep the next-request setting in the isolated preload, never in synced preferences.
function screenControls() {
  let mode = "ask",
    busy = false,
    redraw = () => {}
  const choices = [
    ["off", "オフ", "画面操作の申請をすべて拒否します。"],
    ["ask", "アプリごとに確認", "操作するアプリ名を確認して、許可または拒否します。"],
    [
      "full",
      "フルアクセス",
      "最初の申請でフルアクセスを許可すると、今回の依頼中はほかのアプリの通常の申請も自動で許可します。",
    ],
  ]
  window.addEventListener(
    "DOMContentLoaded",
    () => {
      const tools = document.getElementById("ai-tools")
      const model = document.getElementById("ai-model")
      if (!tools || !model) return
      const host = document.createElement("div")
      host.id = "kadai-screen-access"
      host.style.cssText = "flex:0 1 auto;min-width:0;margin-left:auto"
      tools.append(host)
      const root = host.attachShadow({ mode: "closed" })
      root.innerHTML = `<style>
      :host{font:13px/1.5 -apple-system,BlinkMacSystemFont,"Yu Gothic UI",sans-serif;color:#eef3f5}
      *{box-sizing:border-box}button{font:inherit;cursor:pointer;color:inherit;border:0;background:none}
      svg{width:17px;height:17px;flex:none;fill:none;stroke:currentColor;stroke-width:1.65;stroke-linecap:round;stroke-linejoin:round}
      button:focus-visible{outline:2px solid #8de7d1;outline-offset:-2px}
      #chip{display:flex;align-items:center;gap:6px;padding:6px 9px;border-radius:10px;max-width:100%;color:#b9ecdf;background:#93eed50e}
      #chip:hover{background:#ffffff15}#chip span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
      #chip[data-mode=full]{color:#ffcf94;background:#ffc67b14}
      #chip[data-mode=off]{color:#c1c5ce}#chip[data-mode=stop]{color:#ffc0b8;background:#ff938817}
      #panel{position:fixed;inset:auto;margin:0;width:min(348px,calc(100vw - 20px));max-height:calc(100dvh - 20px);
        color:#f5f6f8;background:#202328;border:1px solid #ffffff24;border-radius:18px;padding:9px;box-shadow:0 14px 42px #0008;overflow:auto}
      h3{font-size:14px;font-weight:620;margin:7px 10px 10px;display:flex;align-items:center;gap:8px}
      h3 svg{color:#9aebd8}#options button{width:100%;display:grid;text-align:left;grid-template-columns:1fr 18px;
        gap:3px 10px;padding:10px 12px;border-radius:11px;line-height:1.55}
      #options button:hover{background:#ffffff0d}#options button[aria-checked=true]{background:#92eed514;color:#b0f4e4}
      #options button[data-id=full] b{color:#ffd29c}#options button[data-id=full][aria-checked=true]{background:#ffc67b12;color:#ffd29c}
      #options b{font-weight:600;font-size:13.5px}#options span{grid-row:2;grid-column:1/3;color:#c0c5cd;font-size:12px}
      #options button[aria-checked=false] svg{visibility:hidden}
      footer{margin:8px 8px 3px;padding:10px 3px 2px;border-top:1px solid #ffffff18;font-size:12px;color:#bbc1ca;line-height:1.6}
      @media(max-width:550px){#chip{padding:6px;gap:4px}}
    </style>
    <button type="button" id="chip" aria-haspopup="dialog" aria-expanded="false"></button>
    <section popover="auto" id="panel" role="dialog" aria-labelledby="access-title">
      <h3 id="access-title"></h3><div id="options" role="radiogroup" aria-label="画面操作の権限"></div>
      <footer>許可は依頼ごとに解除されます。OSの許可やファイルのアクセス範囲は変わりません。</footer>
    </section>`
      const chip = root.querySelector("#chip"),
        panel = root.querySelector("#panel")
      const monitor =
        '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="13" rx="3"/><path d="M8 21h8m-4-4v4m-4-11l3 3 5-5"/></svg>'
      root.querySelector("h3").innerHTML = monitor + "Codex の画面操作"
      const opts = choices.map(([key, title, hint]) => {
        const b = document.createElement("button")
        b.type = "button"
        b.dataset.id = key
        b.setAttribute("role", "radio")
        b.innerHTML =
          "<b>" +
          title +
          '</b><svg aria-hidden="true" viewBox="0 0 24 24"><path d="m5 12 5 5L20 7"/></svg><span>' +
          hint +
          "</span>"
        b.onclick = (e) => {
          if (!e.isTrusted || busy) return
          mode = key
          panel.hidePopover()
          redraw()
          chip.focus()
        }
        root.querySelector("#options").append(b)
        return b
      })
      const place = () => {
        const box = chip.getBoundingClientRect()
        panel.style.left =
          Math.max(10, Math.min(innerWidth - panel.offsetWidth - 10, box.right - panel.offsetWidth)) + "px"
        panel.style.top = Math.max(10, box.top - panel.offsetHeight - 9) + "px"
      }
      let detail = ""
      ipcRenderer.on("codex-access", (_, data) => {
        if (!busy) return
        detail =
          { pending: "許可待ち", denied: "拒否済み", allowed: "許可済み", full: "フルアクセス" }[data.state] +
          " · " +
          data.name
        redraw()
      })
      redraw = () => {
        host.hidden = model.value !== "cli:codex" && !busy
        if (host.hidden && mode === "full") mode = "ask"
        if (!busy) detail = ""
        if ((host.hidden || busy || model.disabled) && panel.matches(":popover-open")) panel.hidePopover()
        const title = choices.find((c) => c[0] === mode)[1]
        const label = busy
          ? detail
            ? "停止 · " + detail
            : "Codex を停止"
          : "画面操作 · " + (mode === "ask" ? "確認する" : title)
        chip.dataset.mode = busy ? "stop" : mode
        chip.disabled = !busy && model.disabled
        chip.innerHTML = busy
          ? '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="3" fill="currentColor"/></svg><span></span>'
          : monitor + '<span></span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 10 5 5 5-5"/></svg>'
        chip.querySelector("span").textContent = label
        chip.setAttribute("aria-label", busy ? "Codex の処理を停止" : "画面操作の権限、" + title)
        chip.title = busy ? label : "Codex の画面操作を設定"
        for (const b of opts) b.setAttribute("aria-checked", String(b.dataset.id === mode))
      }
      panel.ontoggle = () => chip.setAttribute("aria-expanded", String(panel.matches(":popover-open")))
      panel.onkeydown = (e) => {
        const i = opts.indexOf(root.activeElement)
        if (i >= 0 && ["ArrowUp", "ArrowDown"].includes(e.key)) {
          e.preventDefault()
          opts[(i + (e.key === "ArrowDown" ? 1 : 2)) % 3].focus()
        }
      }
      chip.onclick = (e) => {
        if (!e.isTrusted) return
        if (busy) {
          ipcRenderer.send("codex-stop")
          return
        }
        if (panel.matches(":popover-open")) {
          panel.hidePopover()
          return
        }
        panel.showPopover({ source: chip })
        place()
        opts.find((b) => b.dataset.id === mode).focus({ preventScroll: true })
      }
      window.addEventListener("resize", () => {
        if (panel.matches(":popover-open")) place()
      })
      model.addEventListener("change", redraw)
      new MutationObserver(redraw).observe(model, {
        childList: true,
        attributes: true,
        attributeFilter: ["hidden", "disabled"],
      })
      redraw()
    },
    { once: true },
  )
  return async (req) => {
    if (req?.tool !== "codex") return ipcRenderer.invoke("cli-ask", req)
    if (busy) return { ok: false, msg: "Codexが処理中です。" }
    const selected = mode
    if (mode === "full") mode = "ask"
    busy = true
    redraw()
    try {
      return await ipcRenderer.invoke("cli-ask", req, selected)
    } finally {
      busy = false
      redraw()
    }
  }
}
