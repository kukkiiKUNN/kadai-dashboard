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
let shellPath = null, readingPath = null
function getPath() {
  if (shellPath !== null) return Promise.resolve(shellPath)
  if (IS_WIN) { shellPath = process.env.PATH || ""; return Promise.resolve(shellPath) }
  if (readingPath) return readingPath
  return readingPath = new Promise((done) => {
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
    if (!path.isAbsolute(d)) continue
    for (const n of names) {
      if (n.endsWith(".ps1")) continue
      const p = path.join(d, n)
      try { if (fs.statSync(p).isFile()) return p } catch (e) {}
    }
  }
  return null
}

// 名前に使えない文字をよける
function safeName(n, i) {
  const raw = path.basename(String(n || "")).normalize("NFC").replace(/[\\/:*?"<>|\x00-\x1f]/g, "_").replace(/[ .]+$/g, "")
  if (!raw || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(raw)) return "file" + i
  const ext = path.extname(raw).slice(0, 12)
  return Array.from(path.parse(raw).name).slice(0, 45).join("") + ext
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
async function ask(req, workDir, access, verifiedExe) {
  const tool = String(req && req.tool)
  if (!TOOLS.includes(tool)) return { ok: false, msg: "使えないAIです" }
  const exe = verifiedExe || await findOne(tool)
  if (!exe) return { ok: false, msg: (tool === "claude" ? "Claude Code" : "Codex") + " が見つからないよ。インストールしてログインしてね" }
  let prompt = String(req.prompt || "")
  if (prompt.length > 200000) return { ok: false, msg: "会話が長すぎます。新しいチャットで質問してください。" }
  const files = Array.isArray(req.files) ? req.files : []
  if (files.length > 12) return { ok: false, msg: "資料は課題本文を含めて12件までです。添付を減らしてください。" }
  for (const f of files) {
    if (typeof f?.text === "string") {
      if (f.text.length > 200000) return { ok: false, msg: "資料のテキストが20万文字を超えています。添付を減らしてください。" }
    } else if (typeof f?.data !== "string" || !f.data.length || f.data.length >= 12000000 ||
               f.data.length % 4 || !/^[a-zA-Z0-9+/]+={0,2}$/.test(f.data)) {
      return { ok: false, msg: "大きすぎるか、読み取れない添付があります。添付を確認してください。" }
    }
  }

  // 質問ごとに資料を分け、以前の同名ファイルにも今回の資料にも上書きしない。
  const dir = workDir || fs.mkdtempSync(path.join(os.tmpdir(), "kadai-ai-"))
  let inDir = dir, created
  const inputs = []
  try {
    if (workDir && files.length) {
      const parent = path.join(dir, "資料")
      fs.mkdirSync(parent, { recursive: true })
      if (fs.lstatSync(parent).isSymbolicLink()) return { ok: false, msg: "資料の保存先を確認してください。" }
      inDir = fs.mkdtempSync(path.join(parent, "質問-"))
      created = fs.lstatSync(inDir)
    }
    const names = files.map((f, i) => {
      const { name, ext } = path.parse(safeName(f.name, i))
      const bytes = typeof f.text === "string" ? f.text : Buffer.from(f.data, "base64")
      for (let j = 1; ; j++) {
        const leaf = name + (j === 1 ? "" : " (" + j + ")") + ext
        try {
          fs.writeFileSync(path.join(inDir, leaf), bytes, { flag: "wx", mode: 0o600 })
          if (created) inputs.push(leaf)
          return leaf
        } catch (e) { if (e.code !== "EEXIST") throw e }
      }
    })
    if (names.length) {
      const folder = workDir ? "資料/" + path.basename(inDir) + "/" : "./"
      prompt = "今回の資料の場所は " + folder + " です。この中の " + JSON.stringify(names) + " だけを参照し、以前の資料は参照しないでください。\n" + prompt
    }

    if (access && tool === "codex") {
      access.images = names.flatMap((n,i) => files[i].image && /\.jpg$/i.test(n) ? [path.join(inDir,n)] : [])
    }
    if (names.length) access?.progress?.(names.length + "件の資料を準備しました")
    access?.progress?.((tool === "codex" ? "Codex" : "Claude Code") + " の応答を待っています")
    const before = workDir ? snapshot(workDir) : null
    const res = tool === "codex"
      ? await require("./codex").runCodex(exe, dir, prompt, !!workDir,
          { ...process.env, PATH: await getPath(), NO_COLOR: "1" }, access)
      : await run(exe, ["-p", "--output-format", "stream-json", "--verbose", "--allowedTools",
          workDir ? "Read,Glob,Grep,Write,Edit" : "Read,Glob,Grep"], dir, prompt, access?.progress)
    if (res.msg) return { ok: false, msg: res.msg }
    let text = res.out
    text = String(text || "").trim()
    if (res.timeout) return { ok: false, msg: "時間がかかりすぎたので止めたよ（5分）" }
    if (!text || res.code !== 0) {
      const err = String(res.err || "") + "\n" + (res.code !== 0 ? text : "")
      if (/login|log in|auth|ログイン/i.test(err)) return { ok: false, msg: "設定の「AIアカウント」からログインし直してください。" }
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
    if (!workDir) await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 3 })
    // 制作物を残す場合も、今回渡した入力だけは一時ファイルとして片付ける。
    if (created && fs.existsSync(inDir)) {
      const current = fs.lstatSync(inDir)
      if (!current.isDirectory() || current.dev !== created.dev || current.ino !== created.ino ||
          fs.lstatSync(path.dirname(inDir)).isSymbolicLink()) throw new Error("資料の一時保存先が変わったため、削除できませんでした。")
      for (const name of inputs) await fs.promises.rm(path.join(inDir, name), { force: true })
      try { await fs.promises.rmdir(inDir) }
      catch (e) { if (!["ENOTEMPTY", "EEXIST", "ENOENT"].includes(e.code)) throw e }
    }
  }
}

function claudeLine(line, progress) {
  let event
  try { event = JSON.parse(line) } catch { return }
  if (event.type === "result") return event.is_error ? {msg:"Claude Code が処理を完了できませんでした。利用状況を確認してください。"} : {out:String(event.result || "")}
  if (event.type !== "assistant") return
  for (const block of event.message?.content || []) {
    if (block.type === "tool_use") progress?.(({Read:"資料を読み取り中",Glob:"ファイルを検索中",Grep:"本文を検索中",Write:"ファイルを作成中",Edit:"ファイルを編集中"})[block.name] || "ツールを使用中")
    if (block.type === "text" && block.text) progress?.(block.text.slice(0,300))
  }
}

async function run(exe, args, cwd, input, progress) {
  const env = { ...process.env, PATH: await getPath(), NO_COLOR: "1" }
  return new Promise((done) => {
    const child = spawn(exe, args, { cwd, env, shell: IS_WIN && /\.cmd$/i.test(exe), windowsHide: true })
    let out = "", err = "", timeout = false
    const timer = setTimeout(() => { timeout = true; child.kill() }, TIME_LIMIT)
    let result
    require("node:readline").createInterface({input:child.stdout}).on("line", line => {
      result = claudeLine(line, progress) || result
    })
    child.stderr.setEncoding("utf8").on("data", (d) => { if (err.length < 20000) err += d })
    child.on("error", (e) => { clearTimeout(timer); done({ out, err: String(e.message), timeout, code: -1 }) })
    child.on("close", (code) => { clearTimeout(timer); done({ out, err, timeout, code, ...result }) })
    child.stdin.on("error", () => {})
    child.stdin.end(input)
  })
}

module.exports = { findOne, getPath, ask, claudeLine }
