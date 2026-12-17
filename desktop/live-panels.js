// The advanced sheet renders a second view of Settings. Keep the actual live
// nodes mounted in it so asynchronous results never land in a hidden copy.
function bindPermissionPanels({ PC, openAuth, makePanel, makePcPanel, toast, askOK }) {
  const byId = (id) => document.getElementById(id)
  const latest = {}
  function read(key, task, done, failed, force = false) {
    if (latest[key] && !force) return
    clearTimeout(latest[key])
    function finish(fn, value) {
      if (latest[key] !== timer) return
      clearTimeout(timer)
      delete latest[key]
      try {
        fn(value)
      } catch {
        failed()
      }
    }
    const timer = (latest[key] = setTimeout(() => finish(failed), 12000))
    Promise.resolve()
      .then(task)
      .then(
        (r) => finish(done, r),
        () => finish(failed),
      )
  }
  function loadAuth(force = false) {
    const head = byId("auth-head"),
      go = byId("auth-go"),
      box = byId("auth-list")
    if (!head || !go || !box) return
    head.setAttribute("role", "status")
    head.textContent = "Googleの権限を確認中…"
    go.disabled = true
    go.onclick = null
    const failed = () => {
      box.replaceChildren()
      head.textContent = "権限を確認できませんでした。もう一度お試しください"
      go.disabled = true
    }
    read(
      "google",
      () => new Promise((ok, ng) => google.script.run.withSuccessHandler(ok).withFailureHandler(ng).authInfo()),
      (r) => {
        if (!r?.ok || !Array.isArray(r.list) || !r.list.length) return failed()
        const missing = r.list.filter((x) => x.ok === false).length
        const unknown = r.list.filter((x) => typeof x.ok !== "boolean").length
        head.textContent =
          missing || unknown
            ? [missing ? "未許可 " + missing + " 件" : "", unknown ? "確認できない項目 " + unknown + " 件" : ""]
                .filter(Boolean)
                .join(" ・ ")
            : "すべて許可済み"
        go.disabled = !missing || !r.url
        if (!go.disabled) go.onclick = () => openAuth(r.url)
        const details = document.createElement("details")
        const summary = document.createElement("summary")
        summary.textContent = "権限の内訳（" + r.list.length + "件）"
        details.append(summary)
        details.open = !!missing || !!unknown
        for (const x of r.list) {
          const row = document.createElement("div")
          row.className = "set-row"
          row.innerHTML =
            '<div class="info"><div class="t"></div><div class="d"></div></div><span class="au-st"></span>'
          row.querySelector(".t").textContent = x.t
          if (x.main) {
            const tag = document.createElement("span")
            tag.className = "au-tag"
            tag.textContent = "必要"
            row.querySelector(".t").append(tag)
          }
          row.querySelector(".d").textContent = x.d
          const st = row.querySelector(".au-st")
          st.textContent = x.ok === true ? "許可済み" : x.ok === false ? "未許可" : "不明"
          st.classList.add(x.ok === true ? "ok" : x.ok === false ? "ng" : "na")
          details.append(row)
        }
        box.replaceChildren(details)
      },
      failed,
      force,
    )
  }
  function size(n) {
    return n > 1e9 ? (n / 1e9).toFixed(1) + "GB" : n > 1e6 ? (n / 1e6).toFixed(1) + "MB" : Math.ceil(n / 1e3) + "KB"
  }
  function loadPc(force = false) {
    const root = byId("pc-root"),
      amount = byId("pc-size"),
      box = byId("pc-files")
    if (!PC || !root || !box) return
    root.textContent = "保存先を確認中…"
    amount.textContent = "計算中…"
    box.textContent = "一覧を読み込み中…"
    if (PC.location)
      read(
        "location",
        () => PC.location(),
        (r) => {
          if (r?.ok) root.textContent = r.v
        },
        () => {},
        force,
      )
    const unavailable = () => {
      if (root.textContent === "保存先を確認中…") root.textContent = "保存先を確認できませんでした"
      amount.textContent = "フォルダを読み取れません。PCの権限と保存先をご確認ください"
    }
    read(
      "folder",
      () => PC.info(),
      (r) => {
        if (!r?.ok) return unavailable()
        root.textContent = r.v.root
        amount.textContent = r.v.parts.map((p) => p.name + " " + size(p.bytes)).join(" ／ ")
      },
      unavailable,
      force,
    )
    const listFailed = () => {
      box.textContent = "ファイル一覧を取得できませんでした"
    }
    read(
      "files",
      () => PC.list({ part: "AIの制作物" }),
      (r) => {
        if (!r?.ok || !Array.isArray(r.v)) return listFailed()
        box.replaceChildren()
        const files = r.v
          .filter((f) => !f.dir && !/(^|\/)資料\//.test(f.name))
          .sort((x, y) => y.time - x.time)
          .slice(0, 30)
        if (!files.length) {
          box.textContent = "まだありません"
          return
        }
        files.forEach((f) => {
          const row = document.createElement("div")
          row.className = "pc-row"
          row.innerHTML =
            '<span></span><small></small><button type="button">開く</button><button type="button">場所</button><button type="button">ゴミ箱へ</button>'
          row.querySelector("span").textContent = f.name
          row.querySelector("small").textContent = size(f.bytes)
          const [open, show, del] = row.querySelectorAll("button")
          const file = { part: "AIの制作物", name: f.name }
          open.onclick = () =>
            PC.open(file).then((x) => {
              if (!x.ok) toast(x.msg)
            })
          show.onclick = () => PC.show(file)
          del.onclick = () =>
            askOK("ゴミ箱に入れる？", "「" + f.name + "」をゴミ箱に入れます", () => {
              PC.remove(file).then((x) => {
                toast(x?.ok && x.v ? "ゴミ箱に入れました" : "移動できませんでした")
                loadPc(true)
              })
            })
          box.append(row)
        })
      },
      listFailed,
      force,
    )
  }
  function init() {
    makePanel()
    if (PC) makePcPanel()
    if (PC && byId("pc-size")) {
      const b = document.createElement("button")
      b.className = "btn ghost"
      b.type = "button"
      b.textContent = "再確認"
      b.onclick = () => loadPc(true)
      byId("pc-size").closest(".set-row").append(b)
    }
    document.addEventListener("kadai-advanced-open", () => {
      loadAuth()
      loadPc()
    })
  }
  return { init, loadAuth, loadPc }
}
