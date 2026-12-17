// このパソコンに入っている Claude Code / Codex を呼ぶ係
// ログインやお金はそれぞれのCLIのまま。キーやログイン情報はサーバー（Apps Script）には送らない
const { spawn, execFile } = require("child_process")
const fs = require("fs")
const os = require("os")
const path = require("path")

const IS_WIN = process.platform === "win32"
const TOOLS = ["claude", "codex"]
const TIME_LIMIT = 5 * 60 * 1000 // 5分で打ち切り

// Mac のアプリは、ターミナルと同じ PATH をもらえないので、ログインシェルから聞いておく
let shellPath = null
function getPath() {
  if (shellPath !== null) return Promise.resolve(shellPath)
  if (IS_WIN) { shellPath = process.env.PATH || ""; return Promise.resolve(shellPath) }
  return new Promise((done) => {
    const sh = process.env.SHELL || "/bin/zsh"
    execFile(sh, ["-lic", "echo __P__$PATH"], { timeout: 6000 }, (err, out) => {
      const m = String(out || "").match(/__P__(.*)/)
      const home = os.homedir()
      const extra = ["/opt/homebrew/bin", "/usr/local/bin", home + "/.local/bin", home + "/.claude/local", home + "/.npm-global/bin", home + "/.bun/bin", home + "/.volta/bin"]
      shellPath = [m ? m[1].trim() : "", process.env.PATH || "", ...extra].filter(Boolean).join(":")
      done(shellPath)
    })
  })
}

// CLI の場所を探す
async function findOne(name) {
  const dirs = (await getPath()).split(IS_WIN ? ";" : ":")
  if (IS_WIN) {
    const home = os.homedir()
    dirs.push(path.join(process.env.APPDATA || "", "npm"), path.join(home, ".local", "bin"))
  }
  const names = IS_WIN ? [name + ".cmd", name + ".exe", name + ".ps1"] : [name]
  for (const d of dirs) {
    for (const n of names) {
      if (n.endsWith(".ps1")) continue
      const p = path.join(d, n)
      try { if (fs.statSync(p).isFile()) return p } catch (e) {}
    }
  }
  return null
}

async function list() {
  const found = []
  for (const t of TOOLS) if (await findOne(t)) found.push(t)
  return found
}

// 名前に使えない文字をよける
function safeName(n, i) {
  const s = path.basename(String(n || "")).replace(/[\\/:*?"<>|\x00-\x1f]/g, "_").slice(0, 80)
  return s || "file" + i
}

// いまフォルダにあるファイルの一覧（作ったファイルを見つける用）
function snapshot(dir) {
  const out = {}
  const walk = (d, depth) => {
    let items = []
    try { items = fs.readdirSync(d, { withFileTypes: true }) } catch (e) { return }
    for (const e of items) {
      if (e.name.startsWith(".")) continue
      const p = path.join(d, e.name)
      if (e.isDirectory()) { if (depth < 4) walk(p, depth + 1) }
      else { try { out[path.relative(dir, p).split(path.sep).join("/")] = fs.statSync(p).mtimeMs } catch (err) {} }
    }
  }
  walk(dir, 1)
  return out
}

// 聞く。req = { tool, prompt, files: [{ name, text } か { name, data(base64) }] }
// workDir があれば、そこを作業フォルダにして、その中にだけファイルを作れるようにする
async function ask(req, workDir) {
  const tool = String(req && req.tool)
  if (!TOOLS.includes(tool)) return { ok: false, msg: "使えないAIです" }
  const exe = await findOne(tool)
  if (!exe) return { ok: false, msg: (tool === "claude" ? "Claude Code" : "Codex") + " が見つからないよ。インストールしてログインしてね" }
  const prompt = String(req.prompt || "").slice(0, 200000)

  // 資料を置く場所：作業フォルダがあれば「その中の 資料/」、なければ一時フォルダ（終わったら消す）
  const dir = workDir || fs.mkdtempSync(path.join(os.tmpdir(), "kadai-ai-"))
  const inDir = workDir ? path.join(workDir, "資料") : dir
  fs.mkdirSync(inDir, { recursive: true })
  try {
    const files = Array.isArray(req.files) ? req.files.slice(0, 12) : []
    files.forEach((f, i) => {
      const p = path.join(inDir, safeName(f.name, i))
      if (typeof f.text === "string") fs.writeFileSync(p, f.text.slice(0, 200000), "utf8")
      else if (typeof f.data === "string" && f.data.length < 12000000) fs.writeFileSync(p, Buffer.from(f.data, "base64"))
    })

    const outFile = path.join(os.tmpdir(), "kadai-ai-answer-" + Date.now() + ".txt")
    // 質問は引数ではなく入力（stdin）で渡す（文字がこわれない・Windowsでも安全）
    // 作業フォルダがあるときだけ、ファイルを作る・直すのを許す（場所はそのフォルダの中だけ）
    const args = tool === "claude"
      ? ["-p", "--output-format", "text", "--allowedTools", workDir ? "Read,Glob,Grep,Write,Edit" : "Read,Glob,Grep"]
      : ["exec", "--skip-git-repo-check", "--sandbox", workDir ? "workspace-write" : "read-only", "--color", "never", "-o", outFile, "-"]
    const before = workDir ? snapshot(workDir) : null

    const res = await run(exe, args, dir, prompt)
    let text = res.out
    if (tool === "codex") {
      try { text = fs.readFileSync(outFile, "utf8") } catch (e) {}
      try { fs.unlinkSync(outFile) } catch (e) {}
    }
    text = String(text || "").trim()
    if (res.timeout) return { ok: false, msg: "時間がかかりすぎたので止めたよ（5分）" }
    if (!text || res.code !== 0) {
      const err = String(res.err || "") + "\n" + (res.code !== 0 ? text : "")
      if (/login|log in|auth|ログイン/i.test(err)) return { ok: false, msg: "ログインが切れてるみたい。ターミナルで " + tool + " を開いてログインしてね" }
      return { ok: false, msg: "答えをもらえなかったよ" + (err.trim() ? "：" + err.trim().split("\n").pop().slice(0, 200) : "") }
    }
    // 新しく作った・書きかえたファイル（資料フォルダは除く）
    let made = []
    if (workDir) {
      const after = snapshot(workDir)
      made = Object.keys(after).filter((k) => !k.startsWith("資料/") && after[k] !== before[k]).slice(0, 50)
    }
    return { ok: true, text: text.slice(0, 60000), made }
  } finally {
    if (!workDir) fs.rm(dir, { recursive: true, force: true }, () => {})
  }
}

function run(exe, args, cwd, input) {
  return new Promise(async (done) => {
    const env = { ...process.env, PATH: await getPath(), NO_COLOR: "1" }
    const child = spawn(exe, args, { cwd, env, shell: IS_WIN && /\.cmd$/i.test(exe), windowsHide: true })
    let out = "", err = "", timeout = false
    const timer = setTimeout(() => { timeout = true; child.kill() }, TIME_LIMIT)
    child.stdout.on("data", (d) => { if (out.length < 400000) out += d })
    child.stderr.on("data", (d) => { if (err.length < 20000) err += d })
    child.on("error", (e) => { clearTimeout(timer); done({ out, err: String(e.message), timeout, code: -1 }) })
    child.on("close", (code) => { clearTimeout(timer); done({ out, err, timeout, code }) })
    child.stdin.on("error", () => {})
    child.stdin.end(input)
  })
}

module.exports = { list, ask }
