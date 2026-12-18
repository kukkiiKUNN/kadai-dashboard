// google.script.run のかわり（アプリの中だけで使う）
// ブラウザ版と同じ書き方のまま、サーバーの関数をアプリ経由で呼べるようにする
(function () {
  if (!window.kadaiApp) return
  function runner(onOk, onNg, userObj) {
    return new Proxy({}, {
      get: function (_, name) {
        if (name === "withSuccessHandler") return function (f) { return runner(f, onNg, userObj) }
        if (name === "withFailureHandler") return function (f) { return runner(onOk, f, userObj) }
        if (name === "withUserObject") return function (o) { return runner(onOk, onNg, o) }
        if (typeof name !== "string" || name === "then") return undefined
        return function () {
          var args = JSON.parse(JSON.stringify(Array.prototype.slice.call(arguments)))
          window.kadaiApp.call(name, args).then(function (r) {
            if (r && r.ok) {
              if (r.v?.localWarning) window.aiToast?.(r.v.localWarning)
              if (onOk) onOk(r.v, userObj)
              return
            }
            var err = new Error((r && r.msg) || "通信に失敗しました")
            err.name = "ScriptError"
            if (onNg) onNg(err, userObj)
            else console.error(err)
          }, function (e) {
            var err = new Error("通信に失敗しました")
            if (onNg) onNg(err, userObj)
            else console.error(e)
          })
        }
      }
    })
  }
  window.kadaiDesktop = true
  window.google = window.google || {}
  window.google.script = {
    run: runner(null, null, undefined),
    host: { close: function () {}, setHeight: function () {}, setWidth: function () {}, editor: { focus: function () {} } },
    history: { push: function () {}, replace: function () {}, setChangeHandler: function () {} },
    url: { getLocation: function (cb) { cb({ hash: "", parameter: {}, parameters: {} }) } }
  }
})()
