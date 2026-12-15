// アプリ本体のアップデート（GitHub の Release から取ってくる）
//  Mac     … KadaiDashboard-x.y.z-mac-arm64.zip（または x64）を取って、アプリを入れかえて開き直す
//  Windows … KadaiDashboard-x.y.z-win-setup.exe を取って、裏でインストールして開き直す
const { app, net } = require("electron")
const fs = require("fs")
const path = require("path")
const { spawn, execFileSync } = require("child_process")

const REPO = "kukkiiKUNN/kadai-dashboard"
const LATEST_URL = process.env.KADAI_RELEASES_URL || "https://api.github.com/repos/" + REPO + "/releases/latest"
const RELEASES_PAGE = "https://github.com/" + REPO + "/releases/latest"

// "1.2.0" が "1.1.9" より新しいか
function isNewer(a, b) {
  const x = String(a).split(".").map((n) => parseInt(n, 10) || 0)
  const y = String(b).split(".").map((n) => parseInt(n, 10) || 0)
  for (let i = 0; i < 3; i++) {
    if ((x[i] || 0) > (y[i] || 0)) return true
    if ((x[i] || 0) < (y[i] || 0)) return false
  }
  return false
}

// この端末に合うファイルを Release の中から選ぶ
function pickFile(files) {
  if (process.platform === "darwin") return files.find((f) => f.name.endsWith("-mac-" + process.arch + ".zip"))
  if (process.platform === "win32") return files.find((f) => /-win-setup\.exe$/i.test(f.name))
  return files.find((f) => f.name.endsWith("-linux-" + process.arch + ".zip"))
}

// 新しいバージョンがあれば { ver, url, name, size, notes, page } を返す。なければ null
async function check() {
  let res
  try {
    res = await net.fetch(LATEST_URL, { headers: { Accept: "application/vnd.github+json" }, cache: "no-store" })
  } catch (e) {
    throw new Error("GitHubにつながりません")
  }
  if (res.status === 404) return null // まだ Release がない
  if (!res.ok) throw new Error("GitHubから情報をもらえませんでした (" + res.status + ")")
  const data = await res.json()
  const ver = String(data.tag_name || "").replace(/^v/, "")
  const file = pickFile(data.assets || [])
  if (!ver || !file || !isNewer(ver, app.getVersion())) return null
  return {
    ver: ver,
    url: file.browser_download_url,
    name: file.name,
    size: file.size || 0,
    notes: data.body || "",
    page: data.html_url || RELEASES_PAGE
  }
}

// ダウンロードしながら進み具合(0〜100)を知らせる
async function download(info, onProgress) {
  const folder = path.join(app.getPath("temp"), "kadai-dashboard-update")
  fs.rmSync(folder, { recursive: true, force: true })
  fs.mkdirSync(folder, { recursive: true })
  const file = path.join(folder, info.name)

  let res
  try {
    res = await net.fetch(info.url, { cache: "no-store" })
  } catch (e) {
    throw new Error("ダウンロードできませんでした（ネットを確認してね）")
  }
  if (!res.ok || !res.body) throw new Error("ダウンロードできませんでした (" + res.status + ")")

  const total = Number(res.headers.get("content-length")) || info.size || 0
  const out = fs.createWriteStream(file)
  const reader = res.body.getReader()
  let got = 0
  let lastPct = -1
  while (true) {
    const part = await reader.read()
    if (part.done) break
    got += part.value.length
    if (!out.write(Buffer.from(part.value))) await new Promise((ok) => out.once("drain", ok))
    const pct = total ? Math.min(99, Math.floor((got * 100) / total)) : 0
    if (pct !== lastPct) {
      lastPct = pct
      onProgress(pct)
    }
  }
  await new Promise((ok, ng) => out.end((err) => (err ? ng(err) : ok())))
  if (info.size && fs.statSync(file).size !== info.size) throw new Error("ダウンロードが途中で切れました")
  onProgress(100)
  return file
}

// ---------- Mac：.app を入れかえる ----------
function macAppPath() {
  // …/KadaiDashboard.app/Contents/MacOS/KadaiDashboard → …/KadaiDashboard.app
  return path.resolve(process.execPath, "..", "..", "..")
}

// 入れかえられない場所で動いていたら、その理由を返す
function macProblem() {
  const target = macAppPath()
  if (!target.endsWith(".app")) return "アプリの場所がわかりませんでした"
  if (target.startsWith("/Volumes/")) return "DMGの中から直接開いています。アプリケーションフォルダに入れてから開いてね"
  if (target.includes("/AppTranslocation/")) return "ダウンロードした場所のまま開いています。アプリケーションフォルダに入れてから開き直してね"
  try {
    fs.accessSync(path.dirname(target), fs.constants.W_OK)
    fs.accessSync(target, fs.constants.W_OK)
  } catch (e) {
    return "アプリを書きかえる権限がありません"
  }
  return ""
}

function installMac(file) {
  const problem = macProblem()
  if (problem) throw new Error(problem)
  const target = macAppPath()
  const folder = path.dirname(file)
  const unzipped = path.join(folder, "new")
  fs.rmSync(unzipped, { recursive: true, force: true })
  fs.mkdirSync(unzipped)
  execFileSync("/usr/bin/ditto", ["-x", "-k", file, unzipped])
  const name = fs.readdirSync(unzipped).find((n) => n.endsWith(".app"))
  if (!name) throw new Error("ダウンロードしたファイルの中にアプリがありませんでした")

  // このアプリが終わるのを待ってから入れかえて、もう一度開くスクリプト
  const script = path.join(folder, "swap.sh")
  fs.writeFileSync(script, [
    "#!/bin/sh",
    "while kill -0 " + process.pid + " 2>/dev/null; do sleep 0.3; done",
    'OLD="$1"',
    'NEW="$2"',
    'rm -rf "$OLD.new"',
    '/usr/bin/ditto "$NEW" "$OLD.new" || { open "$OLD"; exit 1; }',
    'rm -rf "$OLD" && mv "$OLD.new" "$OLD"',
    '/usr/bin/xattr -cr "$OLD" 2>/dev/null',
    'open "$OLD"',
    ""
  ].join("\n"))
  spawn("/bin/sh", [script, target, path.join(unzipped, name)], { detached: true, stdio: "ignore" }).unref()
}

// ---------- Windows：インストーラーを裏で動かす ----------
function installWin(file) {
  // /S = 画面を出さずにインストール、--force-run = 終わったらアプリを開く
  spawn(file, ["/S", "--updated", "--force-run"], { detached: true, stdio: "ignore" }).unref()
}

// インストールを始める。このあとアプリはすぐ終わる
function install(file) {
  if (process.platform === "darwin") return installMac(file)
  if (process.platform === "win32") return installWin(file)
  throw new Error("このパソコンでは自動アップデートできません")
}

module.exports = { check, download, install, isNewer, RELEASES_PAGE }
