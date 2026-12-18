window.addEventListener(
  "DOMContentLoaded",
  () => {
    const { cli, macPrivacy } = window.kadaiApp || {}
    const byId = (id) => document.getElementById(id)
    const pane = byId("stab-advanced"),
      select = byId("ai-model"),
      usage = byId("ppage-ai")
    if (!cli?.status || !pane || !select || !usage || byId("pc-accounts")) return
    const style = document.createElement("style")
    style.textContent = `
  .pc110{min-width:0;line-height:1.6;font-size:14px}
  .pc110 .pc-actions{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
  .pc110 .d,.pc110 .pc-small{font-size:12px;line-height:1.6;color:var(--g-muted,#9ba3af);overflow-wrap:anywhere}
  .pc110 .pc-actions button,.pc110 button{font:inherit;font-size:13px;border:0;cursor:pointer;padding:8px 14px;border-radius:10px;background:#8882;color:inherit;white-space:nowrap}
  .pc110 button:disabled{cursor:default;opacity:.55}
  .pc110 .pc-actions button:hover:not(:disabled),.pc110 button:hover:not(:disabled){background:#8883}
  .pc110 button:focus-visible,.pc110 a:focus-visible{outline:2px solid #84d5ba;outline-offset:2px}
  .pc110 .pc-state{font-size:12px;font-weight:500;color:var(--g-muted,#a2a8b0);margin-left:9px}
  .pc110 .pc-state[data-value=ready]{color:#65bc9c}
  .pc110 .pc-state[data-value=limited],.pc110 .pc-state[data-value=expired]{color:#e2985a}
  .pc110 .pc-small{margin:6px 0}
  .pc110 .pc-usage{border:1px solid #8883;border-radius:15px;padding:14px;margin:12px 0;background:#8881}
  .pc110 .pc-head{display:flex;gap:5px;justify-content:space-between;align-items:center;flex-wrap:wrap}
  .pc110 .pc-total{margin-top:6px;font-size:14px;font-variant-numeric:tabular-nums}
  .pc110 progress{display:block;width:100%;height:6px;border:0;appearance:none;margin:7px 0;border-radius:6px;overflow:hidden}
  .pc110 progress::-webkit-progress-bar{background:#8883}
  .pc110 progress::-webkit-progress-value{background:#63b79d}
  .pc110 a{color:inherit;text-decoration:underline;text-underline-offset:3px;font-size:12px}
  #auth-list summary{cursor:pointer;padding:8px 0;font-size:13px}
  #pc-files .pc-row{flex-wrap:wrap}
  #pc-files .pc-row span{min-width:75px}
  #pc-usage-title{margin:12px 0 7px;font-weight:650;font-size:14px}
  `
    document.head.append(style)
    const node = (tag, cls, text) => {
      const n = document.createElement(tag)
      if (cls) n.className = cls
      if (text) n.textContent = text
      return n
    }
    function button(label, action) {
      const b = node("button", "btn ghost", label)
      b.type = "button"
      b.onclick = action
      return b
    }
    function section(title, sub, id) {
      const section = node("details", "assistant-fold")
      section.dataset.pcLive = ""
      section.id = id
      const summary = node("summary", "", title)
      summary.append(node("span", "", sub))
      const body = node("div", "assistant-fold-body pc110")
      section.append(summary, body)
      pane.insertBefore(section, byId("auth-fold") || pane.firstChild)
      return body
    }
    function row(box, title, subtitle) {
      const item = node("div", "set-row"),
        info = node("div", "info"),
        name = node("div", "t", title)
      const detail = node("div", "d", subtitle),
        actions = node("div", "pc-actions")
      info.append(name, detail)
      item.append(info, actions)
      box.append(item)
      return { name, detail, actions }
    }
    const accounts = section("AIアカウント", "このPCのログイン", "pc-accounts")
    const tools = ["codex", "claude"],
      names = { codex: "Codex", claude: "Claude Code" }
    const entries = {},
      states = {},
      generation = {},
      changing = new Set()
    const labels = {
      ready: "利用可能",
      signedOut: "未ログイン",
      changing: "手続き中",
      expired: "再ログインが必要",
      limited: "上限に到達",
      other: "アカウントでログインが必要",
      unknown: "確認できません",
      missing: "未インストール",
      loading: "確認中…",
    }
    const use = node("div", "pc110")
    use.id = "pc-usage"
    const heading = usage.querySelector(".use-head .ttl")
    if (heading) heading.textContent = "Gemini の使用量"
    use.append(node("div", "", "このPCのAI"))
    use.firstChild.id = "pc-usage-title"
    use.append(
      node("div", "pc-small", "このアプリで回答を受け取った回数です。v1.0.10 以降、アカウント別に集計します。"),
    )
    usage.append(use)
    const feedback = node("div", "pc-small")
    feedback.setAttribute("role", "status")
    for (const tool of tools) {
      const r = (entries[tool] = row(accounts, names[tool], ""))
      r.state = node("span", "pc-state", "確認中…")
      r.state.setAttribute("role", "status")
      r.name.append(r.state)
      r.card = node("section", "pc-usage")
      use.append(r.card)
      r.manage = button("ログイン", () => manage(tool))
      r.actions.append(r.manage)
    }
    const again = button("再確認", () => refresh())
    accounts.append(
      node(
        "div",
        "pc-small",
        "公式CLIと同じアカウントを使います。変更はこのPCで同じCLIを使うほかのアプリにも反映されます。",
      ),
      again,
      feedback,
    )
    if (macPrivacy) {
      const privacy = section("PCの権限", "Macのシステム設定", "pc-permissions")
      const message = node("div", "pc-small")
      message.setAttribute("role", "status")
      for (const [key, title, sub] of [
        ["files", "ファイルとフォルダ", "「課題ダッシュボード」の保存先へのアクセスを確認します。"],
        ["disk", "フルディスクアクセス", "必要な場合のみ、課題ダッシュボードのアクセス範囲をMac側で選びます。"],
        [
          "control",
          "システムとアプリの保護の上書き",
          "画面操作は「Codex Computer Use」を確認します。以前のmacOSでは「アクセシビリティ」です。",
        ],
      ]) {
        const r = row(privacy, title, sub)
        r.actions.append(
          button("開く", async () => {
            const ok = await macPrivacy.open(key).catch(() => false)
            message.textContent = ok
              ? "「" + title + "」で対象アプリを選んでください。"
              : "システム設定の「プライバシーとセキュリティ」を開いてください。"
          }),
        )
      }
      privacy.append(
        node(
          "div",
          "pc-small",
          "開くだけで権限は変わりません。必要な項目だけ許可してください。アプリが一覧にない場合は、追加ボタンから選べます。",
        ),
        button("アプリの場所を表示", () => macPrivacy.locate()),
        message,
      )
    }
    function display(tool, s) {
      states[tool] = s
      const r = entries[tool]
      const state = labels[s.state] || labels.unknown
      r.state.textContent = state
      r.state.dataset.value = s.state
      const connected = !!s.email
      r.detail.textContent = connected
        ? [s.email, s.plan].filter(Boolean).join("  ·  ")
        : s.state === "missing"
          ? "公式CLIをインストールして再確認してください。"
          : s.state === "changing"
            ? "手続きを完了してください。"
            : s.state === "other"
              ? "公式アカウントのログインが必要です。"
              : s.state === "unknown"
                ? "接続とログイン状態を再確認してください。"
                : s.state === "loading"
                  ? ""
                  : (tool === "codex" ? "ChatGPT" : "Claude") + " アカウントを使います。"
      r.manage.disabled = ["loading", "missing", "changing"].includes(s.state)
      r.manage.textContent = connected ? "ログアウト" : "ログイン"
      r.manage.setAttribute("aria-label", names[tool] + " " + r.manage.textContent)
      const top = node("div", "pc-head")
      top.append(node("b", "", names[tool]), r.state.cloneNode(true))
      r.card.replaceChildren(top)
      if (s.usage) {
        r.card.append(
          node("div", "pc-total", "今日 " + s.usage.today + " 回　·　直近7日間 " + s.usage.week + " 回"),
        )
        for (const l of s.limits || []) {
          const period =
            l.mins === 10080
              ? "7日間"
              : l.mins && l.mins % 60 === 0
                ? l.mins / 60 + "時間"
                : l.mins
                  ? l.mins + "分"
                  : "利用枠"
          const line = node("div", "pc-small", "アカウント全体（" + period + "）　" + l.used + "% 使用")
          const bar = node("progress")
          bar.max = 100
          bar.value = l.used
          bar.setAttribute("aria-label", line.textContent)
          r.card.append(line, bar)
          if (l.reset)
            r.card.append(
              node(
                "div",
                "pc-small",
                new Date(l.reset).toLocaleString("ja-JP", {
                  month: "numeric",
                  day: "numeric",
                  hour: "2-digit",
                  minute: "2-digit",
                }) + " にリセット",
              ),
            )
        }
        if (tool === "claude") {
          const link = node("a", "", "Claude全体の使用量を開く ↗")
          link.href = "https://claude.ai/settings/usage"
          link.target = "_blank"
          link.rel = "noopener noreferrer"
          r.card.append(link)
        }
      } else if (s.state !== "loading")
        r.card.append(node("div", "pc-small", "設定 → AIアシスト → アカウントと使用量 で確認できます。"))
      syncSelect()
    }
    let initialized = false,
      checking = false
    function syncSelect() {
      if (!initialized) return
      for (const tool of tools) {
        const option = select.querySelector('option[value="cli:' + tool + '"]')
        if (!option) continue
        const s = states[tool]?.state || "loading"
        option.disabled = s !== "ready"
        option.textContent = names[tool] + (option.disabled ? "（" + labels[s] + "）" : "")
      }
      const key = select.value.slice(4)
      const blocked = select.value.startsWith("cli:") && states[key]?.state !== "ready"
      if (!AI.busy) byId("ai-send").disabled = checking || blocked
      if (blocked) byId("ai-note").textContent = "設定 → AIアシスト → アカウントと使用量 でログイン状態を確認してください。"
      else if (!AI.busy) aiProviderView()
    }
    async function check(tool) {
      if (changing.has(tool)) return
      const id = (generation[tool] = (generation[tool] || 0) + 1)
      const value = await cli.status(tool).catch(() => null)
      if (id === generation[tool]) display(tool, value || { state: "unknown" })
    }
    function refresh() {
      return Promise.all(tools.map(check))
    }
    async function manage(tool) {
      if (changing.has(tool)) return
      const action = states[tool]?.email ? "logout" : "login"
      changing.add(tool)
      generation[tool] = (generation[tool] || 0) + 1
      display(tool, { state: "changing" })
      feedback.textContent =
        action === "login" ? "確認後、ブラウザでログインしてください。" : "ログアウトの確認を待っています。"
      const r = await cli.account(tool, action).catch(() => null)
      changing.delete(tool)
      feedback.textContent = r?.cancelled
        ? ""
        : r?.ok
          ? names[tool] + (action === "login" ? " にログインしました。" : " からログアウトしました。")
          : r?.msg || "手続きが完了しませんでした。"
      await check(tool)
    }
    for (const tool of tools) display(tool, { state: "loading" })
    document.addEventListener("kadai-advanced-open", refresh)
    byId("pc-accounts").addEventListener("toggle", (e) => {
      if (e.target.open) refresh()
    })
    byId("use-reload")?.addEventListener("click", refresh)
    document.querySelector('.ptab[data-pt="ai"]')?.addEventListener("click", refresh)
    window.addEventListener("focus", () => {
      if (accounts.closest("dialog[open]") || usage.closest(".show") || select.getClientRects().length) refresh()
    })
    // Keep an unavailable saved selection disabled, never redirect its draft to Gemini.
    window.aiSetModels = () => {
      select.replaceChildren(
        new Option("Gemini 4 Hydrogen", AI_GEMINI),
        ...tools.map((t) => new Option(names[t], "cli:" + t)),
      )
      const saved = acPref("aiModel", "")
      if (tools.some((t) => saved === "cli:" + t)) select.value = saved
      select.disabled = false
      select.onchange = () => {
        aiProviderView()
        setAcPref("aiModel", select.value)
        syncSelect()
      }
      initialized = true
      aiProviderView()
      syncSelect()
      refresh()
    }
    if (AI.inited && select.options.length) window.aiSetModels()
    window.aiCurrentAccountRevision = tool => states[tool]?.revision
    const send = window.aiSend
    window.aiSend = async function () {
      if (!select.value.startsWith("cli:")) return send.apply(this, arguments)
      const tool = select.value.slice(4)
      if (checking || AI.busy) return
      if (select.disabled || states[tool]?.state !== "ready") {
        aiToast("設定の「AIアカウント」で利用状態を確認してください。")
        return
      }
      const draft = byId("ai-text"),
        text = draft.value,
        chat = AI.cur,
        task = window.AITASK?.data
      const attachments = AI.imgs.slice()
      const previous = states[tool]
      if (!text.trim() && !AI.imgs.length) return
      checking = true
      byId("ai-send").disabled = true
      byId("ai-note").textContent = "ログイン状態を確認しています…"
      try {
        await check(tool)
      } finally {
        checking = false
        syncSelect()
      }
      if (
        select.value !== "cli:" + tool ||
        AI.cur !== chat ||
        draft.value !== text || attachments.length !== AI.imgs.length || attachments.some((a,i)=>a !== AI.imgs[i]) ||
        task !== window.AITASK?.data ||
        AI.busy
      )
        return
      if (
        states[tool]?.state !== "ready" ||
        previous.revision !== states[tool].revision ||
        previous.email !== states[tool].email
      ) {
        aiToast("アカウントの状態が変わりました。送信先を確認してください。")
        return
      }
      return send.apply(this, arguments)
    }
  },
  { once: true },
)
