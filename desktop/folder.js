// アプリ専用フォルダの係（アプリ版だけ）
// 書類/課題ダッシュボード/
//   AIの制作物/  … AIの答えや、Claude・Codex が作ったファイル
//   課題の資料/  … 課題の本文や添付のコピー（2回目からすぐ読める）
//   データ/      … 画面が保存する重たいデータ
// 画面からは「このフォルダの中」しかさわれないようにしてある
const fs = require("fs")
const path = require("path")

const PARTS = ["AIの制作物", "課題の資料", "データ"]
const ONE_FILE_MAX = 200 * 1024 * 1024 // 1ファイル200MBまで

function make({ docs, settingsFile, trash }) {
  // ---------- 場所 ----------
  function readSettings() {
    try { return JSON.parse(fs.readFileSync(settingsFile, "utf8")) } catch (e) { return {} }
  }
  function root() {
    const s = readSettings()
    return s.folder || path.join(docs, "課題ダッシュボード")
  }
  function ensure() {
    const r = root()
    PARTS.forEach((p) => fs.mkdirSync(path.join(r, p), { recursive: true }))
    return r
  }
  function setRoot(dir) {
    const s = readSettings()
    s.folder = dir
    fs.mkdirSync(path.dirname(settingsFile), { recursive: true })
    fs.writeFileSync(settingsFile, JSON.stringify(s, null, 2))
    return ensure()
  }

  // ---------- 安全チェック：フォルダの外に出ない ----------
  // 名前に使えない文字は _ にする（フォルダの区切りは / だけ使える）
  function cleanName(s) {
    return String(s || "").replace(/[\\:*?"<>|\x00-\x1f]/g, "_").replace(/^\s+|\s+$/g, "").slice(0, 120)
  }
  // part（3つのどれか）と、その中の場所から、本当の場所を出す
  function where(part, rel) {
    if (!PARTS.includes(part)) throw new Error("使えないフォルダです")
    const base = path.join(ensure(), part)
    const bits = String(rel || "").split("/").map(cleanName).filter((b) => b && b !== "." && b !== "..")
    const full = path.resolve(base, ...bits)
    if (full !== base && !full.startsWith(base + path.sep)) throw new Error("フォルダの外には書けません")
    return full
  }
  // 同じ名前があったら「名前 (2).txt」のようにずらす
  function freeName(full) {
    if (!fs.existsSync(full)) return full
    const ext = path.extname(full), stem = full.slice(0, full.length - ext.length)
    for (let i = 2; i < 1000; i++) {
      const p = stem + " (" + i + ")" + ext
      if (!fs.existsSync(p)) return p
    }
    return stem + " " + Date.now() + ext
  }

  // ---------- できること ----------
  // Do not block the Electron main thread on a large or cloud-backed folder.
  async function info() {
    const r = root()
    async function size(dir) {
      let n = 0
      for (const e of await fs.promises.readdir(dir, {withFileTypes:true})) {
        const p = path.join(dir,e.name)
        if (e.isSymbolicLink()) continue
        try { n += e.isDirectory() ? await size(p) : (await fs.promises.stat(p)).size }
        catch (err) { if (err.code !== "ENOENT") throw err }
      }
      return n
    }
    const parts = await Promise.all(PARTS.map(async name => {
      const dir = path.join(r,name)
      await fs.promises.mkdir(dir,{recursive:true})
      return {name,bytes:await size(dir)}
    }))
    return {root:r,parts}
  }

  // 書く。req = { part, name, text } か { part, name, data(base64) }。keep=true なら同じ名前は上書きしないでずらす
  function save(req) {
    req = req || {}
    let full = where(req.part, req.name)
    if (req.keep !== false) full = freeName(full)
    fs.mkdirSync(path.dirname(full), { recursive: true })
    if (typeof req.text === "string") {
      if (req.text.length > ONE_FILE_MAX) throw new Error("大きすぎます")
      fs.writeFileSync(full, req.text, "utf8")
    } else if (typeof req.data === "string") {
      const buf = Buffer.from(req.data, "base64")
      if (buf.length > ONE_FILE_MAX) throw new Error("大きすぎます")
      fs.writeFileSync(full, buf)
    } else throw new Error("書く中身がありません")
    return { path: full, name: path.relative(path.join(root(), req.part), full).split(path.sep).join("/") }
  }

  // 読む。text=true なら文字で、そうでなければ base64 で返す。なければ null
  function load(req) {
    req = req || {}
    const full = where(req.part, req.name)
    if (!fs.existsSync(full) || !fs.statSync(full).isFile()) return null
    const buf = fs.readFileSync(full)
    return req.text ? buf.toString("utf8") : buf.toString("base64")
  }

  // 一覧（中のフォルダも、深さ3まで）
  async function list(req) {
    req = req || {}
    const base = where(req.part, req.dir || "")
    const out = []
    const walk = async (dir, depth) => {
      const items = await fs.promises.readdir(dir, { withFileTypes: true })
      for (const e of items) {
        if (out.length >= 2000) break
        if (e.name.startsWith(".") || e.isSymbolicLink()) continue
        const p = path.join(dir, e.name)
        const rel = path.relative(base, p).split(path.sep).join("/")
        if (e.isDirectory()) { out.push({ name: rel, dir: true }); if (depth < 3) await walk(p, depth + 1) }
        else { try { const st = await fs.promises.stat(p); out.push({ name: rel, bytes: st.size, time: st.mtimeMs }) } catch (err) {} }
      }
    }
    await walk(base, 1)
    return out.slice(0, 2000)
  }

  // ゴミ箱へ（消さずに戻せるように）
  async function remove(req) {
    req = req || {}
    if (!req.name) throw new Error("名前がありません")
    const full = where(req.part, req.name)
    if (!fs.existsSync(full)) return false
    await trash(full)
    return true
  }

  return { PARTS, root, ensure, setRoot, where, info, save, load, list, remove }
}

module.exports = { make }
