// This function is embedded in the dashboard's existing assignment closure.
// Only selected files enter TASK.data. Never infer consent from the server's list.
function installMaterialPicker() {
  const el = (tag, text) => {
    const node = document.createElement(tag)
    if (text != null) node.textContent = text
    return node
  }
  const button = (text, fn) => {
    const b = el("button", text)
    b.type = "button"
    b.onclick = fn
    return b
  }
  const byId = id => document.getElementById(id)
  const key = f => JSON.stringify([f.from, f.kind, f.id || f.url])
  const own = f => f.from === "自分の提出物"
  const usable = f => !f.note && !f.auth && !!(f.kind === "link" ? f.url : f.id && (f.text || f.data))
  const label = f => [f.from, KIND_JA[f.kind], f.name].filter(Boolean).join(" · ")
  const keys = () => (TASK.data?.files || []).map(key)
  const keep = () => !!PC && window.aiShouldKeepSelected?.() === true
  const model = () => byId("ai-model").value
  const modelName = () => byId("ai-model").selectedOptions[0]?.textContent || model()
  const revision = () => model().startsWith("cli:") ? window.aiCurrentAccountRevision?.(model().slice(4)) : undefined
  let cancelRequest, activeDialog, retry, pendingAuth = false, reviewing = false
  let reload, notice = ""

  function dismiss() {
    cancelRequest?.()
    activeDialog?.close()
    pendingAuth = false
  }

  window.aiDetachTask = () => {
    dismiss()
    retry = reload = null
    Object.assign(TASK, { a: null, data: null, loading: false, needAuth: null })
    window.__aiPending = null
    render()
  }

  function requestAuth(url) {
    pendingAuth = true
    activeDialog?.close()
    openAuth(url)
  }

  window.aiRecheckSelection = () => {
    if (pendingAuth && TASK.a && !TASK.loading) reload?.()
  }

  function render() {
    let box = byId("ai-task")
    if (!box) {
      if (!TASK.a) return
      box = el("div")
      box.id = "ai-task"
      byId("ai-imgs").before(box)
    }
    box.replaceChildren()
    box.className = TASK.a ? "show" : ""
    if (!TASK.a) return
    const top = el("div"), actions = el("div"), title = el("strong")
    top.className = "at-top"
    actions.className = "at-auth"
    title.setAttribute("role", "status")
    const detach = button("×", window.aiDetachTask)
    detach.className = "at-close"
    detach.setAttribute("aria-label", "課題を外す")
    top.append(title)
    box.append(top, actions, detach)
    if (TASK.loading || TASK.needAuth) {
      title.textContent = TASK.needAuth?.msg || "課題を確認中…"
      title.title = title.textContent
      if (TASK.loading) {
        const spinner = el("span")
        spinner.className = "at-spin"
        top.prepend(spinner)
        actions.append(button("中止", cancelRequest))
      }
      const url = TASK.needAuth?.url
      if (url) actions.append(button("Googleで許可する", () => requestAuth(url)))
      actions.append(button("再試行", reload), button("課題文のみ", () => loadTask(TASK.a)))
      return
    }
    const d = TASK.data
    title.textContent = d.title || "無題の課題"
    title.title = title.textContent
    top.append(el("span", d.files.length ? "課題文 ＋ 資料 " + d.files.length + "件" : "課題文のみ"))
    actions.append(button("資料を選ぶ", window.aiPickTaskMaterials), button("最新にする", () => loadTask(TASK.a, keys())))
    if (notice) {
      const warning = el("div", notice)
      warning.className = "at-warning"
      warning.setAttribute("role", "alert")
      box.append(warning)
    }
    if (!d.files.length) return
    const list = el("ul")
    d.files.forEach(f => {
      const li = el("li")
      li.title = label(f)
      li.append(el("span", li.title))
      const remove = button("×", () => {
        TASK.data = { ...d, files: d.files.filter(other => other !== f) }
        render()
      })
      remove.setAttribute("aria-label", f.name + "を送信対象から外す")
      li.append(remove)
      list.append(li)
    })
    box.append(list)
  }

  function dialog(title, description, submit, build) {
    const dlg = el("dialog"), footer = el("footer")
    dlg.className = "ai-materials"
    dlg.setAttribute("aria-label", title)
    dlg.append(el("h3", title), el("p", description))
    build(dlg)
    const cancel = button("キャンセル", () => dlg.close())
    const ok = button(submit, () => dlg.close("yes"))
    cancel.autofocus = true
    footer.append(cancel, ok)
    dlg.append(footer)
    document.body.append(dlg)
    activeDialog = dlg
    return new Promise(resolve => {
      dlg.onclose = () => {
        const accepted = activeDialog === dlg && dlg.returnValue === "yes"
        if (activeDialog === dlg) activeDialog = null
        dlg.remove()
        resolve(accepted)
      }
      dlg.showModal()
    })
  }

  async function pick(files) {
    const d = TASK.data, options = []
    const accepted = await dialog("資料を選ぶ", "課題文に加えて送る資料を選択してください。自分の提出物は送信のたびに選びます。", "選択を反映", box => {
      if (!files.length) box.append(el("p", "添付資料はありません。"))
      if (d.warning) box.append(el("p", d.warning))
      files.forEach(f => {
        const row = el("label"), input = el("input")
        input.type = "checkbox"
        input.checked = d.files.includes(f)
        input.disabled = !usable(f)
        options.push({ f, input })
        row.append(input, el("span", label(f) + (input.disabled ? "（" + (f.note || "読み込めません") + "）" : "")))
        box.append(row)
        if (f.auth?.url) box.append(button("Googleで許可する", () => requestAuth(f.auth.url)))
      })
    })
    if (!accepted || TASK.data !== d) return
    TASK.data = { ...d, files: options.filter(o => o.input.checked && usable(o.f)).map(o => o.f) }
    notice = ""
    render()
  }

  // A cancelled Apps Script RPC may still return. Neither a late success nor a
  // late failure may affect the new selection, even on the very same assignment.
  function loadTask(a, wanted = [], choose = false) {
    dismiss()
    const plain = !choose && !wanted.length
    Object.assign(TASK, { a, data: null, loading: true, needAuth: null })
    reload = () => loadTask(a, wanted, choose)
    notice = ""
    return new Promise(resolve => {
      const finish = r => {
        if (cancelRequest !== cancel) return
        clearTimeout(timer)
        cancelRequest = null
        TASK.loading = false
        if (r?.ok !== true || r.needAuth || !Array.isArray(r.files)) {
          TASK.needAuth = r?.needAuth ? r : { failed: true, msg: r?.msg || "読み込めませんでした" }
          render()
          resolve(false)
          return
        }
        const available = plain || r.plain ? [] : r.files
        const remaining = new Set(wanted)
        const files = available.filter(f => usable(f) && remaining.delete(key(f)))
        TASK.data = { ...r, files }
        if (remaining.size) notice = "確認できない資料を外しました。選択を確認してください。"
        render()
        if (choose) pick(available)
        resolve(!remaining.size)
      }
      const cancel = cancelRequest = () => finish({ msg: "読み込みを中止しました" })
      const timer = setTimeout(() => finish({ msg: "課題の確認が時間切れになりました" }), 30000)
      render()
      try {
        google.script.run.withSuccessHandler(finish).withFailureHandler(() => finish()).aiTaskCtx(a.courseId, a.id, plain)
      } catch { finish() }
    })
  }

  window.aiPickTaskMaterials = () => {
    if (TASK.a && !TASK.loading && !activeDialog) return loadTask(TASK.a, keys(), true)
  }

  function saveSelected(a, data) {
    const dir = safe(a.courseName) + "/" + safe(data.title) + "/"
    const copies = []
    if (data.desc) copies.push({ name: "課題文.txt", text: data.desc })
    data.files.forEach((f, index) => {
      if (!f.text && !f.data) return
      const name = (index + 1) + "_" + safe(f.name).replace(/\.[a-z0-9]+$/i, "") + ext(f)
      copies.push(f.text ? { name, text: f.text } : { name, data: f.data })
    })
    Promise.all(copies.map(async copy => {
      try {
        const saved = await PC.save({ ...copy, part: "課題の資料", name: dir + copy.name, keep: true })
        return saved?.ok === true
      } catch { return false }
    })).then(results => {
      const failed = results.filter(ok => !ok).length
      if (failed) toast("PCに保存できなかった資料が " + failed + " 件あります。保存先を確認してください。")
    })
  }

  // Record references only. No PDFs, authorization URLs, or assignment contents
  // are copied into chat history or reused on retry.
  function reference() {
    const { a, data } = TASK
    const context = { chat: AI.cur, model: model(), name: modelName(), revision: revision() }
    if (!a) return context
    context.a = { id: a.id, courseId: a.courseId, courseName: a.courseName }
    context.selected = data?.files.filter(f => !own(f)).map(key) || []
    context.hadSubmission = !!data?.files.some(own)
    return context
  }

  window.aiDraftContext = () => {
    if (!TASK.a) return retry
    const context = reference()
    if (retry) {
      context.model = retry.model
      context.name = retry.name
      context.revision = retry.revision
      context.hadSubmission ||= retry.hadSubmission
    }
    return context
  }

  window.aiReviewSnapshot = () => {
    const { a, data } = TASK
    retry = null
    const context = reference()
    if (!a || !data) return context
    // Both transports synchronously pack the current files before returning.
    queueMicrotask(() => {
      if (keep()) saveSelected(a, data)
      if (TASK.data === data && context.hadSubmission) {
        TASK.data = { ...data, files: data.files.filter(f => !own(f)) }
        render()
      }
    })
    return context
  }

  window.aiRestoreContext = context => {
    if (reviewing || TASK.loading || (context?.chat && context.chat !== AI.cur)) {
      aiToast("現在の会話と読み込み状態を確認してください。")
      return false
    }
    const a = context?.a
    if (TASK.a && (!a || TASK.a.id !== a.id || TASK.a.courseId !== a.courseId ||
        keys().some(k => !context.selected.includes(k)))) {
      aiToast("現在の資料を保護しました。課題を外してから、もう一度お試しください。")
      return false
    }
    retry = context || {}
    if (a) loadTask(a, TASK.a ? keys() : context.selected)
    aiToast(context?.hadSubmission ? "質問を戻しました。提出物は必要な場合に選び直してください。" : "質問を戻しました。送信前に内容を確認してください。")
    return true
  }

  window.aiNeedsReview = () => !!(TASK.a || retry || AI.imgs.length || window.kdChats?.selection())
  window.aiReviewQuestion = async () => {
    if (reviewing || activeDialog || TASK.loading || TASK.needAuth) return false
    reviewing = true
    const { a } = TASK
    const chat = AI.cur, input = byId("ai-text"), draft = input.value
    const excerpt = window.kdChats?.selection()
    const destination = model(), account = revision(), images = AI.imgs.slice(), copy = keep()
    const unchanged = () => excerpt === window.kdChats?.selection() && !AI.busy && AI.cur === chat && TASK.a === a && !TASK.loading && !TASK.needAuth &&
      !byId("ai-model").disabled && !byId("ai-model").selectedOptions[0]?.disabled &&
      destination === model() && revision() === account && input.value === draft &&
      images.length === AI.imgs.length && images.every((image, i) => image === AI.imgs[i]) && copy === keep()
    try {
      // Fetch again with the current Google permissions. A missing file stops
      // this send; it must not be silently replaced, or a cached copy sent.
      const wanted = keys()
      if (wanted.length && !await loadTask(a, wanted)) return false
      if (!unchanged() || (a && !TASK.data)) {
        aiToast("送信先や内容が変わりました。入力欄とアカウントを確認してください。")
        return false
      }
      const data = TASK.data
      if (excerpt && !byId("ai-model").value.startsWith("cli:") && (window.aiTaskPack?.()?.text || "").length+excerpt.length>48900) {
        aiToast("課題文と引き継ぎが長すぎます。引用を短くしてください")
        return false
      }
      const changedModel = retry?.model && retry.model !== destination
      const changedAccount = retry?.model === destination && retry.revision !== account
      const previous = changedModel ? "前回は " + retry.name + " を使用しました。" :
        changedAccount ? "前回からログイン状態が変わっています。" : ""
      const summary = previous + "今回の送信先は " + modelName() + " です。"
      const ok = await dialog("送信内容の確認", summary, "送信する", box => {
        function row(text) {
          const line = el("div", text)
          line.className = "material-row"
          box.append(line)
        }
        if (data) {
          row("課題文 · " + data.title + (a.courseName ? "（" + a.courseName + "）" : ""))
          if (!data.files.length) row("課題の添付資料なし")
          data.files.forEach(f => row(label(f)))
          if (copy) box.append(el("p", "課題文と選択したファイルを、このPCの「課題の資料」に保存します。"))
        }
        images.forEach((image,i) => row((image.file ? "ファイル" : "画像") + " · " + (image.name || String(i+1))))
        if (excerpt) row("引き継ぎ · "+excerpt.length+"文字\n"+excerpt)
        if (draft.trim()) row(draft.trim())
      })
      if (ok && unchanged() && data === TASK.data) return true
      if (ok) aiToast("送信内容や設定が変更されました。もう一度確認してください。")
      return false
    } finally { reviewing = false }
  }

  return a => {
    retry = null
    return loadTask(a, [], acPref("aiTaskPicker", false) === true)
  }
}

function aiRetry(question) {
  if (AI.busy || !question) return
  const input = document.getElementById("ai-text")
  if (input.value || AI.imgs.length) {
    aiToast("下書きを残しました。入力欄と画像を空にしてからお試しください。")
    return
  }
  if (window.aiRestoreContext && !window.aiRestoreContext(question.context)) return
  input.value = question.text
  AI.imgs = (question.imgs || []).map(img => img.file || img.url ? img : ({ ...img, url: "data:" + img.mime + ";base64," + img.data }))
  aiRenderImgs()
  input.dispatchEvent(new Event("input", { bubbles: true }))
  input.focus()
}

const pickerCss = `
#ai-wrap #ai-task.show{display:grid;grid-template-columns:minmax(0,1fr) auto auto;align-items:center;gap:6px 10px;max-height:min(27dvh,160px);padding:7px 10px;background:#1a2021;border-color:#d1fff42b}
#ai-wrap #ai-task .at-top{min-width:0}
#ai-wrap #ai-task .at-top span:not(.at-spin){flex:none;font-size:12px;color:#a8dacc}
#ai-wrap #ai-task .at-auth{margin:0;gap:6px}
#ai-wrap #ai-task .at-auth button{font-size:12px;padding:5px 10px;min-height:30px}
#ai-wrap #ai-task .at-close{font-size:17px;grid-column:-2;grid-row:1}
#ai-wrap #ai-task .at-warning{grid-column:1/-1;font-size:12px;color:#ffda9e}
#ai-wrap #ai-task ul{grid-column:1/-1;flex-wrap:nowrap;margin:0;overflow:auto;scrollbar-width:thin;min-width:0}
#ai-wrap #ai-task li{flex:none;max-width:100%;display:flex;align-items:center;padding:1px 2px 1px 10px;box-sizing:border-box}
#ai-wrap #ai-task li span{min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
#ai-wrap #ai-task li button{flex:none;font-size:15px}
@media(max-width:920px){
  #ai-wrap #ai-task.show{grid-template-columns:minmax(0,1fr) auto;gap:4px 8px}
  #ai-wrap #ai-task .at-auth{grid-column:1/-1}
}
dialog.ai-materials{color-scheme:dark;box-sizing:border-box;width:min(470px,calc(100% - 24px));max-height:86dvh;overflow:auto;overscroll-behavior:contain;background:#1a1d20;color:#f6f7f8;border:1px solid #ffffff28;border-radius:20px;padding:20px;box-shadow:0 18px 80px #0008;font:inherit;font-size:14px;line-height:1.6;overflow-wrap:anywhere}
.ai-materials::backdrop{background:#0009}
.ai-materials h3{margin:0 0 8px;font-size:18px}
.ai-materials p{color:#bfc4cb;margin:8px 0 14px}
.ai-materials label,.ai-materials .material-row{display:flex;gap:10px;align-items:center;border-top:1px solid #fff2;padding:11px 0}
.ai-materials input{margin:0;width:18px;height:18px;flex:none;accent-color:#a3e2cd}
.ai-materials input:disabled+span{color:#acafb4}
.ai-materials footer{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px;margin-top:18px}
.ai-materials button{color:inherit;background:transparent;border:1px solid #fff3;border-radius:12px;padding:9px 14px;cursor:pointer;font:inherit}
.ai-materials button:hover{background:#fff1}
.ai-materials footer button:last-child{background:#eaf6f1;color:#162821;font-weight:600}
.ai-materials :focus-visible{outline:2px solid #a3e2cd;outline-offset:3px}
`

// Match the cached PC layout and the two web source fragments independently.
// A missing/ambiguous anchor skips the entire patch. Never mix old senders and
// new selection code in one document.
function applySafety(html) {
  const task = html.includes("window.AITASK = TASK")
  const core = html.includes("function aiSend() {")
  const edits = []
  const review = "if (window.aiNeedsReview?.() && !await window.aiReviewQuestion()) return;"
  const change = (start, value, end) => {
    const i = html.indexOf(start), j = end ? html.indexOf(end) : i + start.length
    if (i < 0 || html.lastIndexOf(start) !== i || j <= i || j - i > 7600 || (end && j !== html.lastIndexOf(end))) {
      edits.push(null)
    } else edits.push({ i, j, value })
  }
  if (task) {
    change("#ai-task.show{display:block}", pickerCss + "#ai-task.show{display:block}")
    change("  window.aiDetachTask = function () {", "  const beginTask = (" + installMaterialPicker.toString() + ")()\n\n", "  function askTask(a) {")
    change("    loadTask(a)\n  }", "    beginTask(a)\n  }\n\n", "  const oldOpen = window.openDetail")
    change("  function keepTask(a, r) {", "", "  function workName() {")
    change("if (TASK.a && !TASK.loading && !TASK.needAuth?.failed && (TASK.needAuth || TASK.data?.files.some(f=>f.auth))) loadTask(TASK.a)", "window.aiRecheckSelection()")
    change("  function cliSend(tool) {", "  async function cliSend(tool) {")
    const startCli = "    AI.busy = true\n    const chat = AI.cur"
    change(startCli, "    " + review + "\n" + startCli)
    change('    const text = input.value.trim()\n    if (AI.imgs.length) { toast("Claude / Codex では、画像は今のところ送れないよ"); return }',
      '    const text = input.value.trim() || (AI.imgs.length ? "添付資料を確認してください。" : "")')
    change("    aiBubble(\"u\", text)\n    input.value", '    const uploads = AI.imgs.slice()\n    aiBubble("u", text, uploads.filter(f=>!f.file).map(f=>f.url))\n    input.value')
    change("    AI.last = { text: text, imgs: [] }", "    const sentQuestion = AI.last = { text, imgs: uploads, context: window.aiReviewSnapshot() }\n    aiClearImg()")

    change('    const timer = setInterval(() => { status.textContent = CLI_NAME[tool]', '    const trace = window.kdTrace?.(wait,CLI_NAME[tool],chat,uploads.length + (material?.files.length || 0))\n    let finished = false\n    const timer = setTimeout(() => end("会話の準備が時間切れになりました"),45000)\n', '    const end = (msg, reply) => {')
    change("      clearInterval(timer)\n      wait.remove()", "      if (finished) return\n      finished = true\n      clearTimeout(timer)\n      trace?.finish(!msg)\n      if (!trace) wait.remove()")
    change('        let prompt = r.sys +', '        if (finished) return\n        clearTimeout(timer)\n        trace?.add("会話履歴を確認しました")\n        let prompt = r.sys +')
    change('        CLI.ask({ tool: tool, prompt: prompt, files: files, work: work })',
      '        for (const f of uploads) files.push({name:f.name,data:f.data,image:!f.file})\n        trace?.add("PCで " + CLI_NAME[tool] + " を起動しています")\n        CLI.ask({ tool, prompt, files, work, chat, question:text, runId:trace?.id })')
    change('          const bub = end(null, res.text)', '          if (res.localWarning) aiToast(res.localWarning)\n          const bub = end(null, res.text)')
    change('          }).aiCliSave(chat, text, res.text, CLI_NAME[tool])', '            if (!s?.ok) aiToast("会話をサーバーに同期できませんでした")\n          }).withFailureHandler(()=>aiToast("会話をサーバーに同期できませんでした")).aiCliSave(chat, text, res.text, CLI_NAME[tool])')
    change('if (msg) { aiBubble("a", "⚠️ " + msg); return }',
      'if (msg) { uxRetry(aiBubble("a", "⚠️ " + msg), () => aiRetry(sentQuestion), "入力を戻す"); return }')
  }
  if (core) {
    change('  $("#ai-plus").disabled = cli;', '  $("#ai-plus").disabled = false;')
    change('cli ? "画像の追加はGeminiで利用できます"', 'cli ? "画像・ファイルを追加"')
    change("質問を入力してください。画像はGeminiで使えます。","画像やPDFも追加して質問できます。")
    change('aiBubble(m.r === "u" ? "u" : "a", m.t)', 'aiBubble(m.r === "u" ? "u" : "a", m.t, null, false, false, m.model)')
    change("function aiSend() {", 'async function aiSend() {\n  if (AI.imgs.some(f=>f.file)) { aiToast("ファイルを外すか、Codex・Claude Code に切り替えてください"); return; }')
    change('  if (AI.busy || !AI.cur) return;\n  $("#ai-text").value = "さっきの続きを', '  if (AI.busy || !AI.cur) return;\n  if (AI.imgs.length || $("#ai-text").value.trim()) return aiToast("下書きを残すため、入力欄を空にしてください");\n  $("#ai-text").value = "さっきの続きを')
    change('  const started=Date.now();const status=document.createElement("div");status.className="ux-note";status.setAttribute("role","status");typ.querySelector(".bub").appendChild(status);status.textContent="送信しました・回答を待っています";', '  const trace = window.kdTrace?.(typ,"Gemini",sentChat,imgs.length+(window.AITASK?.data?.files.length || 0));')
    change('  const statusTimer=setInterval(()=>{const sec=Math.floor((Date.now()-started)/1000);status.textContent=(sec<20?"回答を待っています":"少し時間がかかっています")+" · "+sec+"秒";},1000);','  const statusTimer = null;')
    change('    typ.remove();\n    if (r.use)', '    trace?.finish(!!r.ok); if(!trace) typ.remove();\n    if (r.use)')
    const startGemini = "  AI.busy = true;\n  aiCloseOptions();"
    change(startGemini, "  " + review + "\n" + startGemini)
    change("const sentQuestion = AI.last = { text: text, imgs: imgs };",
      "const sentQuestion = AI.last = { text, imgs, context: window.aiReviewSnapshot?.() };")
    change("uxRetry(err,()=>{", "uxRetry(err,()=>{ aiRetry(sentQuestion) ", '},"入力を戻す");')
    change("function aiRetry(question) {", aiRetry.toString() + "\n", '$("#ai-send").onclick = aiSend;')
  }
  if (!edits.length || edits.includes(null)) return html
  let boundary = html.length
  const original = html
  for (const { i, j, value } of edits.sort((a, b) => b.i - a.i)) {
    if (j > boundary) return original
    html = html.slice(0, i) + value + html.slice(j)
    boundary = i
  }
  return html
}
module.exports = { applySafety }
