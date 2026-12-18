// Apps Script（PBL試作2）とやりとりする係
// ・画面(HTML)をもらう …… GET  /exec?app=1
// ・サーバーの関数を呼ぶ …… POST /exec   { fn, args, token }
// どちらもアプリの中のGoogleログイン(クッキー)を使う
const { net } = require("electron")

// 本番のURL（デプロイ「UI変更β」）。テストのときだけ環境変数で差しかえる
const EXEC_URL = process.env.KADAI_EXEC_URL ||
  "https://script.google.com/macros/s/AKfycbwBlv-cuZsGApYzr4O4fPi-zavosX8A8kkFNkeyceqooSCzylUp0ZNyP1gsEkZwr8QV/exec"

let token = "" // アプリだけが知っている合言葉。?app=1 でもらう

// Googleのログイン画面（ログインが終わったら ?app=1 に戻ってくる）
function loginUrl() {
  if (process.env.KADAI_LOGIN_URL) return process.env.KADAI_LOGIN_URL
  return "https://accounts.google.com/AccountChooser?continue=" + encodeURIComponent(EXEC_URL + "?app=1")
}

function oops(code, message) {
  const err = new Error(message)
  err.code = code
  return err
}

// 通信する。つながらないときは code: "OFFLINE" のエラーにする
async function send(url, options) {
  try {
    return await net.fetch(url, Object.assign({ credentials: "include", cache: "no-store" }, options))
  } catch (e) {
    throw oops("OFFLINE", "サーバーにつながりません")
  }
}

// JSONが返ってこない ＝ Googleのログイン画面や許可の画面に回された
async function readJson(res) {
  const text = await res.text()
  try {
    return JSON.parse(text)
  } catch (e) {
    if (res.status >= 500) throw oops("SERVER", "サーバーでエラーが起きました (" + res.status + ")")
    throw oops("LOGIN", "Googleへのログインが必要です")
  }
}

// 画面をもらう。返ってくるのは { ok, kind, html, token, user }
async function boot() {
  const res = await send(EXEC_URL + (EXEC_URL.includes("?") ? "&" : "?") + "app=1")
  const data = await readJson(res)
  if (!data.ok) throw oops("SERVER", data.msg || "画面を読み込めませんでした")
  token = data.token || ""
  return data
}

async function post(fn, args) {
  const res = await send(EXEC_URL, {
    method: "POST",
    // History reads can be retried. A stalled prefetch must not block the queue.
    ...(["aiGetChat","aiGetChats"].includes(fn) ? {signal:AbortSignal.timeout(30000)} : {}),
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ fn: fn, args: args || [], token: token })
  })
  return readJson(res)
}

// サーバーの関数を呼ぶ（google.script.run のかわり）
async function call(fn, args) {
  if (!token) await boot()
  let data = await post(fn, args)
  if (!data.ok && data.code === "TOKEN") {
    // 合言葉が古くなっていたら、もらい直してもう1回だけ試す
    await boot()
    data = await post(fn, args)
  }
  return data
}

function setToken(value) {
  token = value || ""
}

module.exports = { EXEC_URL, loginUrl, boot, call, setToken }
