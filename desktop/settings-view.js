// Group the existing, live settings controls without duplicating their state or listeners.
;(function () {
  const byId = (id) => document.getElementById(id)
  const icon = (name, size) => window.kdIcon?.(name, size) || ""
  const narrow = matchMedia("(max-width: 735px)")
  const mac = /Mac/i.test(navigator.platform)
  const groups = [
    ["基本", "profile", "display", "notice"],
    ["学習", "ai", "buddy", "study"],
    ["連携とデータ", "link", "permissions", "storage", "help"],
  ]
  const pages = {
    profile: ["circle-user-round", "プロフィール", "表示名や学校の登録、時間割を管理します。"],
    display: ["palette", "外観と表示", "起動時の画面や、よく使うページの並びを変えられます。"],
    notice: ["bell", "通知", "受け取りたいお知らせと通知先を選べます。"],
    ai: ["sparkles", "AIアシスト", "使うAIのアカウントと、回答や資料の扱いを設定します。"],
    buddy: ["bot", "キャラクター", "画面にいるキャラクターの動きと声を調整します。"],
    study: ["timer", "集中と学習ツール", "集中タイマーの音や、乗換検索の条件を設定します。"],
    link: ["plug", "外部サービス", "Googleや音楽サービスの接続先、外部への通知を管理します。"],
    permissions: ["shield-check", "権限とプライバシー", "連携に必要な権限と、AIに送る内容を確認できます。"],
    storage: ["folder", "保存先とデータ", "端末に保存する内容とGoogleから読み込む範囲を選べます。"],
    help: ["circle-help", "ヘルプとサポート", "使い方と、困ったときの連絡先をまとめています。"],
    usage: ["chart-no-axes-column", "AIの使用量", "サービスごとの回答数や、取得できる利用枠を確認できます。"],
  }
  // A choice to save course material on this computer must not travel with synced preferences.
  function copyKey() {
    const user = typeof CONFIG !== "undefined" && CONFIG?.userCode
    return user && "kd:pcKeepSelected:" + user
  }
  window.aiShouldKeepSelected = () => {
    try {
      const key = copyKey()
      return !!key && localStorage.getItem(key) === "1"
    } catch {
      return false
    }
  }

  const native = (id, terms = []) => ({ id, terms })
  const jump = (title, sub, go, terms, symbol, focus) => ({ title, sub, go, terms: [[title, terms]], symbol, focus })
  const pref = (key, title, sub, initial, values, aliases) =>
    ({ key, title, sub, initial, values, terms: [[title, aliases]] })
  function admin() {
    const tab = byId("tab-admin")
    return typeof CONFIG !== "undefined" && CONFIG?.isAdmin && tab && !tab.hidden && tab.style.display !== "none" &&
      !document.body.classList.contains("ux-user-preview")
  }
  function catalog() {
    const pc = !!byId("pc-accounts")
    const folder = !!byId("pc-fold")
    const privacy = !!byId("pc-permissions")
    return {
      profile: [
        ["アカウント", native("btn-open-profile", [["プロフィールを編集", "表示名 アイコン ニックネーム 名前 アカウント ログアウト"]])],
        ["学校と時間割", native("school-registration", [["学校登録", "学年 クラス 時間割", "#school-select"]])],
        ["学習記録", jump("AIの使用量", "回答数・利用枠・リセット時刻", "usage", "制限", "chart-no-axes-column")],
      ],
      display: [
        ["表示と操作", native("ux-simple", [
          ["シンプル表示", "簡易表示"], ["文字の大きさ", "文字サイズ フォント", "#ux-text"], ["ピン留め", "固定", "#ux-pin-options"],
        ])],
        ["起動とホーム", native("tgl-splash", [
          ["起動画面を表示", "スプラッシュ"], ["時計を表示", "時刻", "#tgl-clock"], ["起動時に開くページ", "ホーム", "#sel-startview"],
        ]), native("tgl-announce", [["お知らせを表示", "告知"], ["検索バーを表示", "", "#tgl-search"]])],
        ["メニュー", native("tgl-stats", [
          ["ページの表示", "メニュー 成績 統計 勉強 モード 暗記カード 乗換 検索 ミニツール 共有ノート 質問板"],
          ["称号", "バッジ", "#sel-badge"],
        ]), admin() && native("legacy-handoff-setting")],
        ["サイドバーの並べ替え", native("ord-list", [["メニューの並べ替え", "順番 サイドバー"]])],
        ["ホーム画面", native("btn-pwa-help", [["ホーム画面に追加", "スマホ アプリ PWA"]])],
      ],
      notice: [
        ["メール通知", native("tgl-reminder", [
          ["締切リマインダー", "締め切り 期限 通知 メール"], ["通知時刻", "毎朝", "#sel-reminder-hour"],
          ["新着課題の通知", "メール", "#tgl-newalert"],
        ])],
        ["ほかの通知先", jump("Discord・LINEの通知", "外部サービスで通知先を管理", "link", "連携", "plug", "#tgl-discord")],
      ],
      ai: [
        ["アカウントと使用量",
          jump("Gemini 4 Hydrogen", "ダッシュボードの共通モデル", "usage", "ジェミニ Google モデル API", "sparkles"),
          pc && native("pc-accounts", [
            ["Codex", "コーデックス OpenAI ChatGPT CLI ログイン ログアウト アカウント", ".pc110 > .set-row:nth-child(1)"],
            ["Claude Code", "クロード Anthropic CLI ログイン ログアウト アカウント", ".pc110 > .set-row:nth-child(2)"],
          ]),
          jump("AIの使用量", "回答数・利用枠・リセット時刻", "usage", "残り 回数 使用率 制限", "chart-no-axes-column")],
        ["新しいチャット",
          pref("kdDefaultMode", "回答モード", "", "steps", [["steps", "ステップ解説"], ["hint", "ヒント"], ["normal", "通常"]], "解説 途中式 ヒント 通常"),
          pref("kdSendKey", "送信キー", "Shift + Enter で改行", "Enter", [["Enter", "Enter"], ["Ctrl+Enter", mac ? "⌘ / Ctrl + Enter" : "Ctrl + Enter"]], "ショートカット 誤送信 改行 Enter"),
          pref("kdAnswerSize", "回答の文字サイズ", "AIとの会話に適用します。", "標準", [["小さめ"], ["標準"], ["大きめ"]], "文字の大きさ フォント 読みやすさ")],
        ["課題と添付資料",
          pref("aiTaskPicker", "課題から質問するとき", "資料は自動で選びません。添付するファイルは送信前に確認できます。", false, [[false, "課題文のみ"], [true, "資料の選択を開く"]], "資料の選択 PDF 添付 画像 提出物 課題文 送信 確認"),
          jump("AIに送る情報", "会話と添付資料の扱いを確認", "permissions", "個人情報 プライバシー", "shield-check", "#kd-send-info")],
        ["PC版の機能",
          pc && jump("Codexの画面操作", "操作の許可と停止方法を確認", "permissions", "アプリ フルアクセス 操作", "monitor", "#kd-screen-info"),
          folder && jump("AIによるファイル作成", "作業フォルダと保存先を管理", "storage", "制作物", "folder", "#pc-make"),
          privacy && jump("PCの権限を確認", "Macのシステム設定を開く", "permissions", "PC権限 Mac", "shield", "#pc-permissions")],
      ],
      buddy: [
        ["キャラクター", native("sel-assistant", [["アシスタント", "キャラクターを表示 ロボット"]])],
        ["見た目と動き", native("l2d-parts-box", [
          ["着せ替え", "見た目 パーツ Live2D"], ["大きさ", "サイズ", "#rng-vrm-size"], ["画面内を移動", "徘徊", "#tgl-wander"],
        ])],
        ["声と読み上げ", native("sel-mv", [["読み上げに使う声", "音声 セリフ"], ["声の大きさ", "音量 ボリューム", "#rng-vv-vol"]])],
        ["Live2Dの詳細", admin() && native("l2d-admin")],
      ],
      study: [
        ["集中タイマー", native("tgl-sound", [["終了音を鳴らす", "タイマー アラーム"], ["タイマー音の種類", "音 試聴", "#sel-sound"]])],
        ["乗換検索", native("sel-transit-count", [["検索結果の表示件数", "乗り換え 電車"], ["少し前の便も含める", "乗換", "#sel-transit-pre"]])],
      ],
      link: [
        ["Google", native("gmail-link-toggle", [["Gmail連携", "メール 連携 Google"]]),
          jump("Googleの許可項目", "権限とプライバシーで確認", "permissions", "Drive Classroom", "shield-check", "#auth-head")],
        ["Discord", native("tgl-discord", [["Discord連携", "通知先 ディスコード webhook テスト"]])],
        ["LINE", native("tgl-line", [["LINE連携", "通知先 ライン トークン テスト"]])],
        ["音楽", native("sp-settings", [["Spotify", "音楽 プレイヤー BGM 接続 ログイン ログアウト"]])],
      ],
      permissions: [
        ["Googleの権限", native("auth-fold", [
          ["Googleの許可項目", "Google権限 ドライブ Classroom スライド ドキュメント Drive"],
          ["許可を取り消す", "アクセス 解除 認証 Google 連携", "a"], ["もう一度確かめる", "再確認 許可", "#auth-re"],
        ])],
        ["PCの権限 · Mac", privacy && native("pc-permissions", [
          ["ファイルとフォルダ", "PC権限 Mac 保存先", ".set-row:nth-child(1)"],
          ["フルディスクアクセス", "フルアクセス すべてのファイル PC権限 Mac", ".set-row:nth-child(2)"],
          ["システムとアプリの保護の上書き", "アクセシビリティ 画面操作 フルアクセス Codex Computer Use PC権限", ".set-row:nth-child(3)"],
        ])],
        ["AIとプライバシー",
          { note: "kd-send-info", title: "AIに送る情報", sub: "選んだAIが質問、直近の会話、課題文、選択した添付資料を処理します。個人情報やパスワードを含めないでください。" },
          pc && { note: "kd-local-history", title: "会話ファイル", sub: "質問と回答をこのPCに会話ごとのJSON（暗号化なし）で保存します。添付本体は含みません。削除後はこのPCのごみ箱で7日間保管し、起動時・定期確認時に消去します。ごみ箱から完全削除もできます。" },
          pc && { note: "kd-screen-info", title: "Codexの画面操作", sub: "画面操作の許可はチャットで選びます。フルアクセスは操作ごとの確認を省くため、必要なときだけ選んでください。操作中はミニ画面から停止できます。Macの権限は別途システム設定で管理します。" },
          jump("課題と添付資料", "質問時に資料選択を開くかを設定", "ai", "PDF", "sparkles", "#kd-pref-aiTaskPicker")],
      ],
      storage: [
        ["このPCのフォルダ", folder && native("pc-fold", [
          ["保存先を開く", "場所 PC ディスク フォルダ"], ["保存先を変更", "使用量 容量 場所を変える", "#pc-move"],
          ["AIによるファイル作成", "Claude Codex 作業フォルダ", "#pc-make"], ["AIの制作物", "ファイル 一覧", "#pc-files"],
        ]), folder && pref("pcKeepSelected", "選択した課題資料をこのPCにも保存", "このPCで、現在のアカウントにだけ適用します。", false, null, "PDF コピー 自動保存 提出物")],
        ["同期とキャッシュ", native("sel-years", [["課題の取得範囲", "Google Classroom 年数 期間"], ["キャッシュ削除", "一時データ 再取得", "#btn-clearcache"]]),
          jump("Classroomと同期", "最新の課題を取り込む", ":sync", "更新", "refresh-cw")],
        ["共有ノートと質問板", native("ux-live-seconds", [["自動更新", "更新間隔 同期 質問板"]])],
        ["バックアップ", native("bk-save", [["バックアップを書き出す", "エクスポート"], ["バックアップから戻す", "復元 インポート", "#bk-load"]])],
      ],
      help: [
        ["サポート", native("btn-bug", [["バグを報告", "不具合 問い合わせ"], ["不具合報告に診断情報を添付", "診断", "#ux-report-diagnostics"]])],
        ["このアプリについて", native("btn-ver", [
          ["バージョン", "更新 履歴 アップデート"], ["使い方ツアー", "操作方法", "#btn-tour"], ["更新のお知らせ", "アップデート", "#btn-whats"],
        ]), jump("利用規約とプライバシー", "ライセンス・個人情報の取り扱い", ":terms", "規約", "info"),
          jump("クレジット", "利用しているサービスと素材", ":credits", "著作権", "info")],
        ["管理者専用", admin() && jump("管理者メニュー", "サイト運営・利用者管理", ":stab:admin", "AI管理 監視 申請 承認 ログ", "shield")],
      ],
      usage: [["", native("ppage-ai")]],
    }
  }

  function install() {
    if (window.kdSettings || !byId("view-settings")) return
    const root = document.createElement("dialog")
    root.id = "kd-settings"
    root.setAttribute("aria-label", "設定")
    // Only static labels and bundled icons are inserted as markup.
    root.innerHTML =
      '<div role="navigation" class="kds-rail" aria-label="設定メニュー">' +
      '<div class="kds-top"><button type="button" class="kds-icon" data-kds="close" aria-label="前の画面に戻る">' +
      icon("arrow-left") + '</button><h2>設定</h2></div>' +
      '<label class="kds-search">' + icon("search", 17) +
      '<input type="search" autocomplete="off" aria-label="設定を検索" placeholder="設定を検索" maxlength="90"><kbd>' +
      (mac ? "⌘ K" : "Ctrl K") + '</kbd></label>' +
      '<div class="kds-list"><div class="kds-results" hidden></div><div class="kds-groups"></div></div>' +
      '<button type="button" class="kds-footer" data-kds="close">' + icon("arrow-left", 16) + '<span></span></button></div>' +
      '<div class="kds-pane"><div class="kds-bar"><button type="button" class="kds-back" data-kds="back"></button>' +
      '<span class="kds-crumb"></span><button type="button" class="kds-icon" data-kds="close" aria-label="設定を閉じる">' +
      icon("x") + '</button></div><div class="kds-scroll"><div class="kds-content"></div></div></div>'
    const find = (selector) => root.querySelector(selector)
    const search = find(".kds-search input")
    const list = find(".kds-list")
    const results = find(".kds-results")
    const menu = find(".kds-groups")
    const content = find(".kds-content")
    const mounted = []
    let current, previousFocus, data, matches = []
    const make = (tag, cls, text) => {
      const el = document.createElement(tag)
      el.className = cls
      if (text) el.textContent = text
      if (tag === "button") el.type = "button"
      return el
    }
    for (const [title, ...keys] of groups) {
      menu.append(make("h3", "kds-group", title))
      for (const key of keys) {
        const [name, label] = pages[key]
        const item = make("button", "kds-item")
        item.dataset.page = key
        item.innerHTML = icon(name) + "<span>" + label + "</span>" + icon("chevron-right", 16)
        menu.append(item)
      }
    }
    function restore() {
      while (mounted.length) mounted.pop()()
    }
    function move(el, parent) {
      // Keep the live node (including listeners and pending asynchronous updates) and its exact return location.
      const marker = document.createComment("settings")
      el.replaceWith(marker)
      parent.append(el)
      const fold = el.matches("details") && !el.open
      if (fold) el.open = true
      mounted.push(() => {
        if (fold) el.open = false
        marker.replaceWith(el)
      })
    }
    function live(id) {
      const source = byId(id)
      if (!source) return null
      const node = source.closest("details.assistant-fold") || source.closest(".set-row") || source
      if (node.hidden || node.style.display === "none") return null
      return node
    }
    function available(item) {
      return !!item && (!item.id || !!live(item.id)) && (item.go !== ":stab:admin" || admin())
    }
    function save(input, item, value) {
      const { key, initial } = item
      try {
        if (key === "pcKeepSelected") {
          if (!copyKey()) throw new Error()
          if (value) localStorage.setItem(copyKey(), "1")
          else localStorage.removeItem(copyKey())
          if (window.aiShouldKeepSelected() !== value) throw new Error()
        } else {
          setAcPref(key, value)
          if (acPref(key, initial) !== value) throw new Error()
        }
        window.dispatchEvent(new Event("kd-prefs-change"))
      } catch {
        const rollback = key === "pcKeepSelected" ? window.aiShouldKeepSelected() : acPref(key, initial)
        if (item.values) input.value = String(rollback)
        else input.checked = !!rollback
        const error = make("div", "kds-error", "保存できませんでした。設定を開き直してください。")
        error.setAttribute("role", "alert")
        input.closest(".set-row").querySelector(".info").append(error)
      }
    }
    function field(item) {
      const { key, title, initial, values } = item
      const value = key === "pcKeepSelected" ? window.aiShouldKeepSelected() : acPref(key, initial)
      const input = document.createElement(values ? "select" : "input")
      input.id = "kd-pref-" + key
      input.setAttribute("aria-label", title)
      if (values) {
        for (const [val, label] of values) input.add(new Option(label || val, String(val)))
        input.value = String(values.some(([val]) => val === value) ? value : initial)
        input.onchange = () => save(input, item, values[input.selectedIndex][0])
        return input
      }
      const label = make("label", "toggle")
      input.type = "checkbox"
      input.checked = value
      input.disabled = key === "pcKeepSelected" && !copyKey()
      input.onchange = () => save(input, item, input.checked)
      label.append(input, make("span", "knob"))
      return label
    }
    function row(item, card, section) {
      const { id, title, sub, key, go, symbol, note } = item
      if (id) {
        const real = live(id)
        move(real, card)
        if (id === "sel-mv") {
          const hint = make("p", "kds-voice-hint", "このキャラクターには現在、設定できる声がありません。")
          real.append(hint)
          mounted.push(() => hint.remove())
        }
        if (id === "pc-accounts") {
          const refresh = real.querySelector(".pc110 > button")
          if (refresh) {
            const button = make("button", "kds-refresh")
            button.innerHTML = icon("refresh-cw", 14) + "再確認"
            button.onclick = () => refresh.click()
            section.querySelector(".kds-section-title").append(button)
          }
        }
        return real
      }
      const el = make(go ? "button" : "div", "set-row" + (go ? " kds-jump" : ""))
      const info = make("span", "info")
      info.append(make("span", "t", title))
      if (sub) info.append(make("span", "d", sub))
      if (symbol) {
        const mark = make("span", "kds-symbol")
        mark.innerHTML = icon(symbol, 19)
        el.append(mark)
      }
      el.append(info)
      if (key) el.append(field(item))
      if (note) el.id = note
      if (go) {
        const arrow = make("span", "kds-next")
        arrow.innerHTML = icon(go.startsWith(":") ? "arrow-up-right" : "chevron-right", 15)
        el.append(arrow)
        el.onclick = () => {
          if (go.startsWith(":")) command(go.slice(1))
          else render(go, null, item.focus)
        }
      }
      card.append(el)
      return el
    }
    function command(action) {
      if (action === "stab:admin" && !admin()) return
      if (action === "stab:admin") close()
      const b = make("button", "mg")
      b.dataset.mg = action
      b.hidden = true
      document.body.append(b)
      b.click()
      b.remove()
    }
    function render(key, item, selector) {
      if (!Object.hasOwn(data, key)) return
      restore()
      content.replaceChildren()
      current = key
      root.classList.remove("kds-index")
      find(".kds-back").innerHTML = key === "usage"
        ? icon("chevron-left", 16) + "AIアシスト" : icon("chevron-left", 16) + "設定"
      find(".kds-crumb").innerHTML = icon("chevron-right", 13) + "<b>" + pages[key][1] + "</b>"
      const title = make("h1", "kds-title", pages[key][1])
      title.tabIndex = -1
      content.append(title, make("p", "kds-intro", pages[key][2]))
      for (const b of menu.querySelectorAll("[data-page]")) {
        if (b.dataset.page === (key === "usage" ? "ai" : key)) b.setAttribute("aria-current", "page")
        else b.removeAttribute("aria-current")
      }
      let target
      for (const [label, ...items] of data[key]) {
        const active = items.filter(available)
        if (!active.length) continue
        const section = make("section", "kds-section")
        const card = make("div", "kds-card")
        if (label) section.append(make("h2", "kds-section-title", label))
        section.append(card)
        content.append(section)
        for (const entry of active) {
          const el = row(entry, card, section)
          if (entry === item) target = el
        }
      }
      if (key === "display" && typeof ordRender === "function") ordRender()
      if (key === "usage") byId("use-reload")?.click()
      if (selector) {
        const node = (target || content).querySelector(selector)
        if (node?.getClientRects().length) target = node.closest(".set-row,.set-col") || node
      }
      find(".kds-scroll").scrollTop = 0
      if (target) {
        target.classList.add("kds-highlight")
        mounted.push(() => target.classList.remove("kds-highlight"))
        target.scrollIntoView({ block: "center", behavior: "instant" })
      }
      title.focus({ preventScroll: true })
    }
    function match(text) {
      return text.normalize("NFKC").toLowerCase().replace(/[ァ-ヶ]/g, (x) => String.fromCharCode(x.charCodeAt(0) - 96))
    }
    function updateSearch() {
      const input = match(search.value.trim())
      menu.hidden = !!input
      results.hidden = !input
      results.replaceChildren()
      matches = []
      list.scrollTop = 0
      if (!input) return
      const words = input.split(/\s+/)
      const test = (text) => words.every((word) => match(text).includes(word))
      for (const [key, sections] of Object.entries(data)) {
        const label = pages[key][1]
        if (test(label)) matches.push({ key, title: label })
        for (const [group, ...items] of sections) {
          for (const item of items.filter(available)) {
            for (const [title, aliases = "", selector] of item.terms || []) {
              if (test([label, group, title, aliases].join(" "))) matches.push({ key, title, item, selector })
            }
          }
        }
      }
      const status = make("p", "kds-count", matches.length ? "検索結果　" + matches.length + "件" : "該当する設定がありません")
      status.setAttribute("role", "status")
      results.append(status)
      for (const { key, title, item, selector } of matches) {
        const b = make("button", "kds-result", title)
        b.append(make("small", "", pages[key][1]))
        b.onclick = () => {
          search.value = ""
          updateSearch()
          render(key, item, selector)
        }
        results.append(b)
      }
    }
    function index() {
      root.classList.add("kds-index")
      const b = menu.querySelector("[aria-current]") || search
      b.focus({ preventScroll: true })
      b.scrollIntoView({ block: "nearest" })
    }
    function back() {
      if (current === "usage" && !root.classList.contains("kds-index")) render("ai")
      else if (narrow.matches && !root.classList.contains("kds-index")) index()
      else close()
    }
    function open(key) {
      if (typeof siteTabMode === "function" && siteTabMode("settings") !== "normal") {
        if (root.open) close()
        window.switchView?.("settings")
        return
      }
      if (!root.open) {
        previousFocus = document.activeElement
        data = catalog()
        search.value = ""
        updateSearch()
        document.body.append(root)
        document.body.classList.add("kd-settings-active")
        find(".kds-footer span").textContent = document.body.classList.contains("review-chat-active") ? "AIアシストに戻る" : "前の画面に戻る"
        root.open = true
      }
      if (!key && narrow.matches) index()
      else render(Object.hasOwn(data, key) ? key : "ai")
    }
    function close() {
      if (!root.isConnected) return
      restore()
      content.replaceChildren()
      root.open = false
      root.remove()
      current = null
      document.body.classList.remove("kd-settings-active")
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true })
    }
    root.addEventListener("close", close)
    root.addEventListener("click", (e) => {
      const target = e.target.closest("button")
      if (!target) return
      if (target.dataset.kds === "close") close()
      if (target.dataset.kds === "back") back()
      if (target.dataset.page && menu.contains(target)) render(target.dataset.page)
      if (target.id === "btn-tour") close()
    })
    search.addEventListener("input", updateSearch)
    search.addEventListener("keydown", (e) => {
      if (!e.isComposing && (e.key === "Enter" || e.key === "ArrowDown")) {
        const first = results.querySelector("button")
        if (first) {
          e.preventDefault()
          if (e.key === "Enter") first.click()
          else first.focus()
        }
      }
    })
    narrow.addEventListener("change", () => {
      if (root.open && !narrow.matches) {
        root.classList.remove("kds-index")
        if (!current) render("ai")
      }
    })
    window.addEventListener("keydown", (e) => {
      if (!root.open || e.isComposing || document.querySelector("dialog[open]:not(#kd-settings),.overlay.show,#tour-wrap.show")) return
      if (e.key === "Escape" || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k")) {
        e.preventDefault()
        e.stopImmediatePropagation()
        if (e.key !== "Escape") {
          if (narrow.matches) index()
          search.focus()
          search.select()
        } else if (search.value) {
          search.value = ""
          updateSearch()
          search.focus()
        } else back()
      } else if (e.key === "Tab") {
        const controls = [...root.querySelectorAll("button:not(:disabled),select:not(:disabled),input:not(:disabled),textarea:not(:disabled),a[href],summary")].filter((x) => x.getClientRects().length)
        const first = controls[0], last = controls[controls.length - 1]
        if ((e.shiftKey && document.activeElement === first) || (!e.shiftKey && document.activeElement === last)) {
          e.preventDefault()
          ;(e.shiftKey ? last : first)?.focus()
        }
      }
    }, true)
    document.addEventListener("click", (e) => {
      const hit = e.target.closest?.('[data-mg],.pquick [data-go="settings"]')
      if (!hit || !hit.closest(".mg,.pquick")) return
      const cmd = hit.dataset.mg || "go:settings"
      const route = {
        "go:settings": "", "stab:display": "display", "stab:assistant": "buddy", "stab:profile": "profile",
        "stab:advanced": "notice", "proftab:ai": "usage",
      }
      if (!Object.hasOwn(route, cmd) || hit.closest("dialog.mg[open]")) return
      if (hit.closest(".pquick")) byId("profile-overlay")?.classList.remove("show")
      try {
        open(route[cmd])
        e.preventDefault()
        e.stopImmediatePropagation()
      } catch {
        close() // Let the existing settings route handle unsupported application versions.
      }
    }, true)
    window.kdSettings = { open, close }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", install, { once: true })
  else install()
})()
