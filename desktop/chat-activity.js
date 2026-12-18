;(() => {
  function install() {
    const by = id => document.getElementById(id)
    const messages = by("ai-msgs"), file = by("ai-file")
    if (typeof window.aiReviewQuestion !== "function" || !messages || !file || typeof AI === "undefined") return
    function node(tag, text) {
      const n = document.createElement(tag)
      if (text) n.textContent = text
      return n
    }
    let active
    window.kadaiApp?.onProgress?.(e => {
      if (active && e.id === active.id) active.add(e.text)
    })
    new MutationObserver(() => {
      if (active && active.chat === AI.cur && !active.host.isConnected) messages.append(active.host)
    }).observe(messages, {childList:true})
    window.kdTrace = (host, provider, chat, count) => {
      const start = Date.now()
      const elapsed = () => Math.floor((Date.now()-start)/1000) + "秒"
      const head = node("div"), time = node("time"), current = node("p")
      current.setAttribute("role","status")
      head.className = "kd-run-head"
      head.append(node("strong",provider),time)
      const details = node("details"), summary = node("summary"), list = node("ol")
      details.open = true
      details.append(summary,list)
      host.className = "kd-run"
      host.replaceChildren(head,current,details)
      const timer = setInterval(() => { time.textContent = elapsed() },1000)
      time.textContent = elapsed()
      let total = 0
      active = {
        host, chat, id:crypto.randomUUID?.() || String(start),
        add(text) {
          if (!text || text === current.textContent || this !== active) return
          const follow = messages.scrollHeight - messages.scrollTop - messages.clientHeight < 115
          current.textContent = text
          const row = node("li")
          row.append(node("time",elapsed()),node("span",text))
          list.append(row)
          if (list.children.length > 100) list.firstChild.remove()
          summary.textContent = "作業履歴　" + (++total) + "件"
          list.scrollTop = list.scrollHeight
          if (follow && host.isConnected) messages.scrollTop = messages.scrollHeight
        },
        finish(ok) {
          clearInterval(timer)
          if (active === this) active = null
          host.classList.add("finished")
          current.remove()
          head.remove()
          details.open = false
          summary.textContent = provider + (ok ? "　回答完了" : "　中断") + " · " + elapsed() + "　作業履歴 " + total + "件"
        }
      }
      active.add(count ? "質問と添付資料 " + count + "件を準備しました" : "質問を受け付けました")
      active.add(provider === "Gemini" ? "Gemini に送信中 · サーバーからの回答待ち" : "会話履歴と利用権限を確認しています")
      return active
    }

    if (!window.kadaiApp) return
    const cli = () => by("ai-model").value.startsWith("cli:")
    const formats = ".pdf,.txt,.md,.json,.csv,.docx,.xlsx,.pptx"
    file.multiple = true
    file.addEventListener("click", () => {
      file.accept = "image/png,image/jpeg,image/webp,image/gif" + (cli() ? ","+formats : "")
    })
    let pending = 0
    const send = window.aiSend
    window.aiSend = function () {
      if (pending) return aiToast("添付の読み込みが終わるまでお待ちください")
      return send.apply(this,arguments)
    }
    window.aiAddImg = f => {
      if (AI.imgs.length + pending >= 4) return aiToast("添付は4件までです")
      if (!f.size || f.size > 8*1024*1024) return aiToast("空でない8MB以下のファイルを選んでください")
      const image = /^image\/(jpeg|png|webp|gif)$/i.test(f.type)
      if (!image && !(cli() && formats.split(",").some(ext => f.name.toLowerCase().endsWith(ext))))
        return aiToast(cli() ? "画像、PDF、テキスト、Office文書を選んでください" : "画像以外はCodex・Claude Codeで追加できます")
      const chat = AI.cur, target = AI.imgs
      pending++
      function finish(item) {
        pending--
        if (!item) return aiToast("添付を読み込めませんでした")
        if (chat !== AI.cur || AI.imgs !== target) return
        item.name = image ? f.name.replace(/\.[^.]+$/, "") + ".jpg" : f.name
        target.push(item)
        aiRenderImgs()
      }
      if (image) return shrinkImg(f, finish)
      const reader = new FileReader()
      reader.onloadend = () => finish(reader.result && {file:true,data:reader.result.split(",")[1],mime:f.type})
      reader.readAsDataURL(f)
    }
    file.onchange = () => {
      Array.from(file.files).forEach(aiAddImg)
      file.value = ""
    }
    by("ai-text").addEventListener("paste", e => {
      if (e.clipboardData?.files.length) {
        e.preventDefault()
        Array.from(e.clipboardData.files).forEach(aiAddImg)
      }
    })
    window.aiRenderImgs = () => {
      const tray = by("ai-imgs")
      tray.replaceChildren()
      tray.style.display = AI.imgs.length ? "flex" : "none"
      AI.imgs.forEach((item,i) => {
        const chip = node("div"), remove = node("button","×")
        chip.className = "kd-file"
        if (!item.file) {
          const img = node("img")
          img.src = item.url
          img.alt = ""
          chip.append(img)
        }
        const name = item.name || "画像 " + (i+1)
        remove.setAttribute("aria-label",name+" を外す")
        remove.onclick = () => { AI.imgs.splice(i,1); aiRenderImgs() }
        chip.append(node("span",name),remove)
        tray.append(chip)
      })
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded",install,{once:true})
  else install()
})()
