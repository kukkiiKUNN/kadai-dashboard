// Enhance the original chat in place. Keep the real message, model and account handlers.
;(() => {
  const id = key => document.getElementById(key)
  const icon = window.kdIcon
  const pref = (key, fallback) => typeof acPref === "function" ? acPref(key, fallback) : fallback
  function element(tag, cls, text) {
    const el = document.createElement(tag)
    el.className = cls
    if (text) el.textContent = text
    return el
  }
  function control(label, symbol, action, full = false) {
    const el = element("button", "kd-action")
    el.type = "button"
    el.setAttribute("aria-label", label)
    el.title = label
    el.innerHTML = icon(symbol, 17)
    if (full) el.append(element("span", "", label))
    el.onclick = action
    return el
  }
  function init() {
    const wrap = id("ai-wrap"), side = id("ai-side"), head = id("ai-head"), tools = id("ai-tools")
    const list = id("ai-chat-list"), input = id("ai-text"), toggle = id("review-history-toggle")
    if (!wrap || !head || !side || !list || !tools || !input || !toggle || !icon ||
        typeof AI === "undefined" || !window.aiRenderList || !window.aiBubble || wrap.dataset.kd) return
    wrap.dataset.kd = "1"
    const settings = (section = "ai") => window.kdSettings?.open(section)
    const back = () => window.switchView("dashboard")
    const brand = control("課題ダッシュボード", "layers", back, true)
    brand.classList.add("kd-brand")
    const collapse = control("履歴を閉じる", "panel-left", () => { toggle.click(); toggle.focus() })
    const strip = element("div", "kd-strip")
    strip.append(brand, collapse)
    const sideLabel = side.querySelector(".ai-side-label")
    sideLabel.before(strip)
    const row = element("div", "kd-row")
    const search = element("input", "kd-search")
    search.type = "search"
    search.placeholder = "履歴を検索"
    search.setAttribute("aria-label", search.placeholder)
    search.hidden = true
    const searchBtn = control("履歴を検索", "search", () => {
      search.hidden = !search.hidden
      searchBtn.setAttribute("aria-expanded", String(!search.hidden))
      if (search.hidden) { search.value = ""; group(); searchBtn.focus() }
      else search.focus()
    })
    search.addEventListener("input", group)
    search.addEventListener("keydown", e => {
      if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); searchBtn.click() }
    })
    const create = id("ai-new")
    create.innerHTML = icon("square-pen", 17) + "新しいチャット"
    row.append(create, searchBtn)
    sideLabel.before(row, search)
    const restore = side.querySelector(".ux-btn")
    const usage = control("AIの使用量", "chart-no-axes-column", () => settings("usage"), true)
    usage.classList.add("kd-link")
    list.after(usage)
    if (restore) {
      restore.classList.add("kd-link")
      restore.innerHTML = icon("trash-2", 16) + "削除したチャットを復元"
      usage.after(restore)
    }
    const footer = element("div", "kd-foot")
    const home = control("ダッシュボードへ", "arrow-left", back, true)
    footer.append(home, control("設定を開く", "settings", () => settings()))
    side.append(footer)
    toggle.innerHTML = icon("panel-left", 19)
    const title = element("div", "kd-title")
    title.innerHTML = icon("sparkles", 20) + "<span>AIアシスト</span>" + icon("chevron-right", 15)
    const homeTop = control("ダッシュボードへ戻る", "arrow-left", back)
    homeTop.classList.add("kd-home")
    head.prepend(homeTop, toggle, title)
    const gear = control("設定", "settings", () => settings(), true)
    gear.classList.add("kd-gear")
    if (window.kadaiApp?.revealChat) head.append(control("会話ファイルを表示", "folder-open", async () => {
      if (!AI.cur || !await window.kadaiApp.revealChat(AI.cur)) aiToast("保存された会話はまだありません")
    }))
    head.append(gear)
    id("ai-rename").innerHTML = icon("pencil", 15)
    id("ai-cards-btn").innerHTML = icon("layers", 18)

    // IDs are creation timestamps. Do not infer the most recent activity from them.
    id("ai-head-name").addEventListener("click", () => { if (small.matches && AI.cur) id("ai-rename").click() })
    const pinKey = "kd-chat-pins:" + String(typeof CONFIG !== "undefined" && CONFIG.userCode || "")
    const pins = new Set()
    try { for (const key of JSON.parse(localStorage.getItem(pinKey) || "[]")) pins.add(String(key)) } catch {}
    const drafts = new Map()
    let items = [], current = AI.cur
    const small = window.matchMedia("(max-width:760px)")
    function group() {
      const buckets = new Map()
      const query = search.value.trim().normalize("NFKC").toLowerCase()
      const today = new Date()
      const day = new Date(today.getFullYear(), today.getMonth(), today.getDate())
      const yesterday = new Date(day)
      yesterday.setDate(day.getDate() - 1)
      for (const { chat, node } of items) {
        if (!String(chat.name).normalize("NFKC").toLowerCase().includes(query)) continue
        const time = Number(chat.id)
        const section = pins.has(chat.id) ? "ピン留め" : time >= +day ? "今日" :
          time >= +yesterday ? "昨日" : "以前のチャット"
        if (!buckets.has(section)) buckets.set(section, [])
        buckets.get(section).push(node)
      }
      const fragment = document.createDocumentFragment()
      for (const key of ["ピン留め", "今日", "昨日", "以前のチャット"]) {
        if (!buckets.has(key)) continue
        const label = element("div", "kd-label", key)
        if (key === "ピン留め") label.insertAdjacentHTML("afterbegin", icon("pin", 13))
        fragment.append(label, ...buckets.get(key))
      }
      if (!fragment.childNodes.length) fragment.append(element("div", "kd-label", query ? "該当するチャットはありません" : "履歴はまだありません"))
      list.replaceChildren(fragment)
    }
    function renderHistory() {
      items = Array.from(list.querySelectorAll(".ai-chat-item"), (node, i) => {
        const chat = AI.chats[i]
        const name = node.querySelector(".nm"), del = node.querySelector(".del")
        name.insertAdjacentHTML("afterbegin", icon("message-square-text", 14))
        const pin = control("ピン留め", "pin", event => {
          event.stopPropagation()
          if (pins.has(chat.id)) pins.delete(chat.id)
          else pins.add(chat.id)
          try { localStorage.setItem(pinKey, JSON.stringify([...pins])) } catch {}
          updatePin()
          group()
          pin.focus()
        })
        function updatePin() {
          const on = pins.has(chat.id)
          pin.title = on ? "ピン留めを解除" : "ピン留め"
          pin.setAttribute("aria-label", chat.name + "の" + pin.title)
          pin.setAttribute("aria-pressed", String(on))
          pin.innerHTML = icon(on ? "pin-off" : "pin", 14)
        }
        updatePin()
        del.before(pin)
        return { chat, node }
      }).sort((a, b) => Number(b.chat.id) - Number(a.chat.id))
      group()
      for (const key of drafts.keys()) if (!AI.chats.some(c => c.id === key)) drafts.delete(key)
      if (current && !AI.cur) { current = null; setDraft() }
      id("ai-head-mode").hidden = !AI.cur
    }
    const render = window.aiRenderList
    window.aiRenderList = function () {
      const result = render.apply(this, arguments)
      window.kdChats?.prune()
      renderHistory()
      return result
    }
    if (AI.inited && AI.chats.length) window.aiRenderList()

    // Drafts (including images) stay in RAM, scoped to the active chat.
    function setDraft(draft) {
      input.value = draft?.text || ""
      AI.imgs = draft?.images || []
      aiRenderImgs()
      input.dispatchEvent(new Event("input", { bubbles: true }))
    }
    const open = window.aiOpen
    window.aiOpen = function (key) {
      let draft
      if (current && current !== key) {
        const review = window.aiDraftContext?.()
        if (input.value || AI.imgs.length || review) drafts.set(current, { text: input.value, images: AI.imgs.slice(), review })
        else drafts.delete(current)
        draft = drafts.get(key)
        setDraft(draft)
        drafts.delete(key)
      }
      current = key
      const result = open.apply(this, arguments)
      if (draft?.review) window.aiRestoreContext?.(draft.review)
      id("ai-head-mode").hidden = false
      return result
    }
    const mode = id("ai-head-mode")
    mode.hidden = !AI.cur
    id("ai-provider").after(mode)
    tools.prepend(id("ai-plus"))
    tools.append(id("ai-send"))
    id("ai-send").innerHTML = icon("arrow-up", 21)
    id("ai-plus").innerHTML = icon("plus", 19)
    id("ai-plus").addEventListener("click", event => {
      if (!window.AITASK?.a || !window.aiPickTaskMaterials) return
      event.preventDefault()
      event.stopImmediatePropagation()
      const dialog = element("dialog", "kd-attach")
      dialog.setAttribute("aria-label", "質問に追加")
      dialog.addEventListener("close", () => dialog.remove(), { once: true })
      dialog.append(control("課題の資料を選ぶ", "file-text", () => {
        dialog.close()
        window.aiPickTaskMaterials()
      }, true))
      dialog.append(control(id("ai-main").classList.contains("is-cli") ? "画像・ファイルを追加" : "画像を追加", "plus", () => {
        dialog.close()
        id("ai-file").click()
      }, true))
      dialog.append(control("閉じる", "x", () => dialog.close(), true))
      document.body.append(dialog)
      dialog.showModal()
    }, true)
    input.placeholder = "質問を入力…"
    input.addEventListener("keydown", e => {
      if (e.key !== "Enter" || e.shiftKey) return
      if (e.isComposing || e.keyCode === 229 ||
          (pref("kdSendKey", "Enter") === "Ctrl+Enter" && !e.ctrlKey && !e.metaKey)) e.stopImmediatePropagation()
    }, true)
    create.addEventListener("click", () => {
      if (!id("ai-new-overlay").classList.contains("show")) return
      const key = pref("kdDefaultMode", "steps")
      for (const card of document.querySelectorAll(".ai-mode-card")) if (card.dataset.mode === key) card.click()
    })
    function preferences() {
      const size = pref("kdAnswerSize", "標準")
      wrap.style.setProperty("--kd-type", size === "大きめ" ? "18px" : size === "小さめ" ? "14px" : "16px")
      id("ai-send").title = pref("kdSendKey", "Enter") === "Ctrl+Enter" ? "送信（Ctrl / ⌘ + Enter）" : "送信（Enter）"
    }
    preferences()
    window.addEventListener("kd-prefs-change", preferences)
    const bubble = window.aiBubble
    window.aiBubble = function (who, text, urls, live) {
      const message = bubble.apply(this, arguments)
      if (!message) return message
      const actions = message.querySelector(".ai-acts")
      if (who === "u") {
        const task = window.AITASK
        const files = arguments.length >= 6 ? [] : [...(task?.data?.files || []), ...AI.imgs.filter(f=>f.file)]
        if (AI.busy && files.length && !id("ai-msgs").querySelector(".ai-typing,.kd-run:not(.finished)")) {
          const info = element("div", "kd-files", files.map(f => f.name || f.title || "添付資料").join("、"))
          info.insertAdjacentHTML("afterbegin", icon("paperclip", 14))
          message.prepend(info)
        }
      }
      if (who === "a" && actions) {
        const label = element("div", "kd-author")
        const model = id("ai-model").value
        const provider = model === "cli:claude" ? "Claude Code" : model === "cli:codex" ? "Codex" : "Gemini"
        label.innerHTML = icon("sparkles", 19)
        label.append(element("strong", "", live ? provider : arguments[5] || "AIアシスト"))
        if (live && mode.textContent) label.append(element("span", "", mode.textContent))
        message.querySelector(".bub").prepend(label)
        for (const [selector, name] of [[".cp", "copy"], [".rt", "refresh-cw"], [".cd", "layers"]]) {
          const btn = actions.querySelector(selector)
          if (btn) {
            btn.title = btn.textContent
            btn.setAttribute("aria-label", btn.title)
            btn.insertAdjacentHTML("afterbegin", icon(name, 15))
          }
        }
        const question = message.previousElementSibling?.classList.contains("u") ? message.previousElementSibling.innerText : ""
        if (/斜方投射|放物運動|投射角|打ち上げ角|初速.*(?:投げ|角度)/.test(question + text))
          actions.before(trajectory(question || text))
      }
      aiScroll()
      return message
    }
    function fit() {
      wrap.style.setProperty("--kd-height", (small.matches && window.visualViewport ? window.visualViewport.height : window.innerHeight) + "px")
    }
    fit()
    window.addEventListener("resize", fit)
    window.visualViewport?.addEventListener("resize", fit)
  }
  if (document.readyState === "loading") window.addEventListener("DOMContentLoaded", init, { once: true })
  else init()

  // Independent teaching aid. Only parse explicitly labelled SI values, never evaluate answer markup.
  function trajectory(text) {
    const source = String(text).normalize("NFKC")
    const v = Number(source.match(/(?:^|[^\d.-])(\d{1,3}(?:\.\d+)?)\s*m\s*\/\s*s(?![2²])/i)?.[1])
    const a = Number(source.match(/(?:^|[^\d.-])(\d{1,2})\s*(?:°|度)/)?.[1])
    const speed = v > 0 && v <= 300 ? v : 20
    const angle = a >= 1 && a <= 89 ? a : 30
    const figure = element("figure", "kd-plot")
    figure.innerHTML = '<figcaption></figcaption><div class="kd-graph"><canvas></canvas><b></b></div>' +
      '<div class="kd-plot-tools"><label>投げる角度 <output></output> <input aria-label="投げる角度" type="range" min="1" max="89"></label></div>' +
      '<details><summary>途中式を見る</summary><div></div></details>'
    const get = q => figure.querySelector(q)
    get("figcaption").textContent = (v === speed && a === angle ? "斜方投射" : "斜方投射の例") + "　初速 " + speed + " m/s　·　空気抵抗なし、同じ高さに着地"
    const canvas = get("canvas"), range = get("input"), bar = get(".kd-plot-tools")
    range.value = angle
    let frame, progress = 0, playing = false
    const run = control("軌道を再生", "play", () => {
      if (playing) return stop()
      if (progress >= 1) progress = 0
      const start = performance.now() - progress * 2600
      playing = true
      run.innerHTML = icon("pause", 15)
      run.setAttribute("aria-label", "一時停止")
      function tick(now) {
        progress = Math.max(0, Math.min(1, (now - start) / 2600))
        draw()
        if (progress < 1 && figure.isConnected) frame = requestAnimationFrame(tick)
        else stop()
      }
      frame = requestAnimationFrame(tick)
    })
    function stop() {
      cancelAnimationFrame(frame)
      playing = false
      run.innerHTML = icon("play", 15)
      run.setAttribute("aria-label", "軌道を再生")
    }
    bar.prepend(run)
    bar.append(control("リセット", "rotate-ccw", () => { range.value = angle; update() }, true))
    function update() {
      stop()
      progress = 0
      const u = speed * Math.sin(+range.value * Math.PI / 180)
      const height = u * u / 19.6
      const meters = height.toLocaleString("ja-JP", { maximumSignificantDigits: 3 })
      get("output").textContent = range.value + "°"
      get("b").textContent = "最高点　" + meters + " m"
      get("details div").textContent = "鉛直方向の初速は " + speed + " × sin " + range.value + "° ≈ " + +u.toPrecision(4) + " m/s。最高点では鉛直方向の速度が 0 になるので、投げた位置からの高さは (初速 × sin θ)² ÷ (2 × 9.8) ≈ " + meters + " m です。"
      draw()
    }
    function draw() {
      const w = canvas.clientWidth, h = canvas.clientHeight
      if (!w || !h) return
      const factor = Math.min(3, devicePixelRatio || 1)
      canvas.width = w * factor
      canvas.height = h * factor
      const c = canvas.getContext("2d")
      c.scale(factor, factor)
      const slope = Math.tan(+range.value * Math.PI / 180)
      const span = Math.min(w - 54, (h - 52) * 4 / slope)
      const x = (w - span) / 2, y = h - 16, top = span * slope / 4
      c.strokeStyle = "#94beb756"
      c.beginPath()
      c.moveTo(16, y)
      c.lineTo(w - 16, y)
      c.stroke()
      c.setLineDash([4, 4])
      c.beginPath()
      c.moveTo(w / 2, y)
      c.lineTo(w / 2, y - top)
      c.stroke()
      c.strokeStyle = "#8de6ce"
      c.lineWidth = 2
      c.beginPath()
      c.moveTo(x, y)
      c.quadraticCurveTo(w / 2, y - 2 * top, x + span, y)
      c.stroke()
      c.setLineDash([])
      c.beginPath()
      c.moveTo(x, y)
      c.quadraticCurveTo(x + span / 4, y - top, w / 2, y - top)
      c.stroke()
      for (const t of [0, 1, .5, progress]) {
        c.fillStyle = t === progress || t === .5 ? "#ffbc79" : "#8de6ce"
        c.beginPath()
        c.arc(x + t * span, y - 4 * top * t * (1 - t), t === progress && progress > 0 || t === .5 ? 6 : 4, 0, Math.PI * 2)
        c.fill()
      }
    }
    update()
    new ResizeObserver(draw).observe(canvas)
    range.oninput = update
    return figure
  }
})()
