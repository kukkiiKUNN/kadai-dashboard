// アプリ本体のアップデート（GitHub の Release から取ってくる）
//  Mac     … KadaiDashboard-x.y.z-mac-arm64.zip（または x64）を取って、アプリを入れかえて開き直す
//  Windows … KadaiDashboard-x.y.z-win-setup.exe を取って、裏でインストールして開き直す
const { app, net } = require("electron")
const fs = require("fs")
const path = require("path")
const { spawn, execFileSync } = require("child_process")

const { validateAsset, verifyForInstall, downloadAsset } = require("./update-transfer")
let verified = null

const REPO = "kukkiiKUNN/kadai-dashboard"
const LATEST_URL = (!app.isPackaged && process.env.KADAI_RELEASES_URL) || "https://api.github.com/repos/" + REPO + "/releases/latest"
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

// 新しいバージョンがあれば { ver, url, name, size, digest, notes, page } を返す。なければ null
async function check() {
  let res
  try {
    res = await net.fetch(LATEST_URL, { headers: { Accept: "application/vnd.github+json" }, cache: "no-store", credentials: "omit", signal: AbortSignal.timeout(20000) })
  } catch (e) {
    throw new Error("GitHubにつながりません")
  }
  if (res.status === 404) return null // まだ Release がない
  if (!res.ok) throw new Error("GitHubから情報をもらえませんでした (" + res.status + ")")
  const data = await res.json()
  const ver = String(data.tag_name || "").replace(/^v/, "")
  const file = pickFile(Array.isArray(data.assets) ? data.assets : [])
  if (!ver || !file || !isNewer(ver, app.getVersion())) return null
  validateAsset(file)
  const source = "https://github.com/" + REPO + "/releases/"
  if (!/^v?\d+\.\d+\.\d+$/.test(data.tag_name) ||
      file.browser_download_url !== source + "download/" + data.tag_name + "/" + file.name) {
    throw new Error("更新ファイルの配布先を確認できませんでした。")
  }
  return {
    ver, url: file.browser_download_url, name: file.name, size: file.size,
    digest: file.digest, notes: data.body || "", page: source + "tag/" + data.tag_name
  }
}

// 100% は配布ファイル全体の検証が完了したときだけ通知する。
async function download(info, onProgress) {
  verified = null
  const copy = { ...info }
  const file = await downloadAsset(copy, app.getPath("temp"), (url, options) => net.fetch(url, options), onProgress)
  verified = { ...copy, file }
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

function startInstaller(exe, args) {
  const child = spawn(exe, args, { detached: true, stdio: "ignore" })
  // spawn() can return a ChildProcess with no PID and emit an error later.
  child.on("error", () => {})
  if (!child.pid) throw new Error("更新プログラムを開始できませんでした。")
  child.unref()
}

function installMac(file) {
  const problem = macProblem()
  if (problem) throw new Error(problem)
  const target = macAppPath()
  // 旧版と同じボリュームの専用フォルダに展開し、終了後のコピーを省く。
  const stage = fs.mkdtempSync(path.join(path.dirname(target), ".kadai-update-"))
  const unzipped = path.join(stage, "payload")
  const bundle = path.join(unzipped, "KadaiDashboard.app")
  try {
    fs.mkdirSync(unzipped)
    execFileSync("/usr/bin/ditto", ["-x", "-k", file, unzipped])
    if (!fs.lstatSync(bundle, { throwIfNoEntry: false })?.isDirectory()) {
      throw new Error("ダウンロードしたファイルの中にアプリがありませんでした")
    }
    execFileSync("/usr/bin/codesign", ["--verify", "--deep", bundle])
    // 起動できるまでは旧版を残す。復元に失敗しても旧版は消さない。
    const script = [
      'OLD="$1"',
      'STAGE="$2"',
      'NEW="$STAGE/payload/KadaiDashboard.app"',
      'BACKUP="$STAGE/previous.app"',
      'while kill -0 "$3" 2>/dev/null; do /bin/sleep 0.3; done',
      'if ! /bin/mv "$OLD" "$BACKUP"; then',
      '  /usr/bin/open "$OLD"',
      '  /bin/rm -rf "$STAGE"',
      '  exit 1',
      'fi',
      'if /bin/mv "$NEW" "$OLD"; then',
      '  if /usr/bin/open "$OLD"; then /bin/rm -rf "$STAGE"; exit 0; fi',
      '  /bin/mv "$OLD" "$NEW" || exit 1',
      'fi',
      '/bin/mv "$BACKUP" "$OLD" || exit 1',
      '/usr/bin/open "$OLD"',
      '/bin/rm -rf "$STAGE"',
      'exit 1'
    ].join("\n")
    startInstaller("/bin/sh", ["-c", script, "kadai-swap", target, stage, String(process.pid)])
  } catch (err) {
    fs.rmSync(stage, { recursive: true, force: true })
    throw err
  }
}

// ---------- Windows：インストーラーを裏で動かす ----------
function installWin(file) {
  // /S = 画面を出さずにインストール、--force-run = 終わったらアプリを開く
  startInstaller(file, ["/S", "--updated", "--force-run"])
}

// インストールを始める。このあとアプリはすぐ終わる
function install(file) {
  const candidate = verified
  verified = null
  try {
    verifyForInstall(file, candidate)
    if (process.platform === "darwin") return installMac(file)
    if (process.platform === "win32") return installWin(file)
    throw new Error("このパソコンでは自動アップデートできません")
  } finally {
    // Windows のインストーラーはまだ実行中。Mac は再利用用リンクだけ残す。
    if (process.platform === "darwin" && candidate?.file === file) {
      try { fs.unlinkSync(file); fs.rmdirSync(path.dirname(file)) } catch {}
    }
  }
}

module.exports = { check, download, install, isNewer, RELEASES_PAGE }
