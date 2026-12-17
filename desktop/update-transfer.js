// No Electron dependency here. Only the GitHub asset's SHA-256 authorizes a file.
const { createHash } = require("node:crypto")
const fs = require("node:fs")
const fsp = require("node:fs/promises")
const path = require("node:path")

const MAX_BYTES = 512 * 1024 * 1024
const TIMEOUT = 45000
class TransferFailure extends Error {}
const badDigest = () => new Error("更新ファイルのSHA-256が一致しません。インストールを中止しました。")

function validateAsset({ size, name, digest }) {
  if (typeof digest !== "string" || !/^sha256:[a-f0-9]{64}$/.test(digest)) {
    throw new Error("配布元のSHA-256を確認できません。しばらくしてから再確認してください。")
  }
  if (!Number.isSafeInteger(size) || size <= 0 || size > MAX_BYTES ||
      typeof name !== "string" || !/^KadaiDashboard(?:-\d+\.\d+\.\d+)?-(?:mac-(?:x64|arm64)\.zip|win-setup\.exe)$/.test(name)) {
    throw new Error("更新ファイルの情報が正しくありません。")
  }
}

async function digestMatches(file, info) {
  if ((await fsp.stat(file)).size !== info.size) return false
  const hash = createHash("sha256")
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk)
  return "sha256:" + hash.digest("hex") === info.digest
}

// A fresh check just before passing the path to ditto or the Windows installer.
// The caller starts the installer and quits synchronously.
function verifyForInstall(file, info) {
  if (!info || info.file !== file || !fs.lstatSync(file).isFile()) throw badDigest()
  const fd = fs.openSync(file, "r")
  try {
    if (fs.fstatSync(fd).size !== info.size) throw badDigest()
    const hash = createHash("sha256")
    const buffer = Buffer.allocUnsafe(256 * 1024)
    let read
    while ((read = fs.readSync(fd, buffer, 0, buffer.length, null))) hash.update(buffer.subarray(0, read))
    if ("sha256:" + hash.digest("hex") !== info.digest) throw badDigest()
  } finally {
    fs.closeSync(fd)
  }
}

async function writeAll(out, bytes, at) {
  for (let i = 0; i < bytes.length;) {
    const { bytesWritten } = await out.write(bytes, i, bytes.length - i, at + i)
    if (!bytesWritten) throw new Error("更新ファイルを保存できませんでした。")
    i += bytesWritten
  }
}

// Offsets are inclusive at the start, exclusive at the end. Timeout measures
// inactivity, so a slow download that continues to make progress can finish.
async function receive(ctx, start, end, partial = false, allowWhole = false) {
  const { info, fetch, out, progress, signal } = ctx
  const headers = partial ? { Range: "bytes=" + start + "-" + (end - 1) } : {}
  const cancel = new AbortController()
  const abort = () => cancel.abort()
  const timer = setTimeout(abort, TIMEOUT)
  let reader
  if (signal.aborted) abort()
  signal.addEventListener("abort", abort, { once: true })
  try {
    const res = await fetch(info.url, { headers, cache: "no-store", signal: cancel.signal, credentials: "omit" })
      .catch(() => { throw new TransferFailure("ダウンロードできませんでした。ネット接続を確認してください。") })
    if (res.status === 200 && allowWhole) {
      // Some servers ignore Range and send the complete file on the first request.
      partial = false
      start = 0
      end = info.size
    }
    if (!res.body || res.status !== (partial ? 206 : 200) ||
        (partial && res.headers.get("content-range") !== "bytes " + start + "-" + (end - 1) + "/" + info.size)) {
      throw new TransferFailure("更新ファイルを取得できませんでした (" + res.status + ")")
    }
    const length = res.headers.get("content-length")
    if (length !== null && Number(length) !== end - start) throw new TransferFailure("更新ファイルのサイズが一致しません。")
    reader = res.body.getReader()
    let offset = start
    while (true) {
      timer.refresh()
      const { done, value } = await reader.read().catch(() => { throw new TransferFailure("ダウンロードが途中で切れました。") })
      if (done) break
      if (cancel.signal.aborted || offset + value.length > end) throw new TransferFailure("更新データを検証できませんでした。")
      await writeAll(out, value, offset)
      offset += value.length
      progress(value.length)
    }
    if (offset !== end) throw new TransferFailure("ダウンロードが途中で切れました。")
    return partial
  } finally {
    clearTimeout(timer)
    signal.removeEventListener("abort", abort)
    if (reader) reader.releaseLock()
    abort()
  }
}

// Mac ZIP: get the central directory first. Only copy large compressed payloads,
// never a path, header, manifest or permission from the previous package.
// We do not extract anything until the complete new ZIP passes SHA-256.
const TAIL = 256 * 1024
const CHUNK = 8 * 1024 * 1024
const MIN_REUSE = 180000

async function readAt(handle, at, length) {
  const buffer = Buffer.allocUnsafe(length)
  for (let i = 0; i < length;) {
    const { bytesRead } = await handle.read(buffer, i, length - i, at + i)
    if (!bytesRead) throw new Error("Incomplete ZIP")
    i += bytesRead
  }
  return buffer
}

// Bounded parser for electron-builder's standard ZIPs, with no ZIP64, extra
// local fields, data descriptors or encrypted entries. Other ZIPs simply
// download all bytes. CRC is only an optimization hint, never a trust check.
async function zipIndex(handle, size) {
  const records = new Map()
  if (size < TAIL || size > MAX_BYTES) return records
  const tail = await readAt(handle, size - TAIL, TAIL)
  const e = TAIL - 22
  if (tail.readUInt32LE(e) !== 0x06054b50 || tail.readUInt16LE(e + 20) !== 0 ||
      tail.readUInt32LE(e + 4) !== 0 || tail.readUInt16LE(e + 8) !== tail.readUInt16LE(e + 10)) return records
  const count = tail.readUInt16LE(e + 10)
  const start = tail.readUInt32LE(e + 16)
  let pos = start - (size - TAIL)
  if (pos < 0 || pos + tail.readUInt32LE(e + 12) !== e || count > 4096) return records
  const entries = []
  for (let i = 0; i < count; i++) {
    if (pos + 46 > e || tail.readUInt32LE(pos) !== 0x02014b50) return records
    const nameLength = tail.readUInt16LE(pos + 28)
    const next = pos + 46 + nameLength + tail.readUInt16LE(pos + 30) + tail.readUInt16LE(pos + 32)
    if (next > e) return records
    const header = tail.readUInt32LE(pos + 42)
    const length = tail.readUInt32LE(pos + 20)
    const flags = tail.readUInt16LE(pos + 8)
    const method = tail.readUInt16LE(pos + 10)
    const blob = header + 30 + nameLength
    if (blob + length > start) return records
    // Exact filename bytes, method, CRC32, compressed and uncompressed sizes.
    const key = tail.toString("hex", pos + 46, pos + 46 + nameLength) + ":" +
      method + ":" + tail.toString("hex", pos + 16, pos + 28)
    entries.push({ header, blob, length, key, flags, method })
    pos = next
  }
  if (pos !== e) return records
  entries.sort((a, b) => a.header - b.header)
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i]
    if (entry.length < MIN_REUSE || (entry.flags & ~0x800) || ![0, 8].includes(entry.method)) continue
    if (entry.blob + entry.length !== (entries[i + 1]?.header ?? start)) continue
    records.set(entry.key, entry)
  }
  return records
}

async function cacheAvailable(folder) {
  try {
    const dir = await fsp.lstat(folder)
    return dir.isDirectory() && !(dir.mode & 0o022) && (!process.getuid || dir.uid === process.getuid())
  } catch { return false }
}

async function copyMatching(ctx, cache, limit) {
  const spans = []
  if (!await cacheAvailable(path.dirname(cache))) return spans
  let old
  try {
    if (!(await fsp.lstat(cache)).isFile()) return spans
    old = await fsp.open(cache, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW)
    const previous = await zipIndex(old, (await old.stat()).size)
    if (!previous.size) return spans
    const next = await zipIndex(ctx.out, ctx.info.size)
    const matches = [...next.values()].filter(x => previous.has(x.key) && x.blob < limit)
      .sort((a, b) => b.length - a.length).slice(0, 16).sort((a, b) => a.blob - b.blob)
    for (const entry of matches) {
      const source = previous.get(entry.key)
      const length = Math.min(entry.length, limit - entry.blob)
      for (let i = 0; i < length; i += TAIL) {
        const chunk = await readAt(old, source.blob + i, Math.min(TAIL, length - i))
        await writeAll(ctx.out, chunk, entry.blob + i)
      }
      spans.push([entry.blob, entry.blob + length])
      ctx.progress(length)
    }
  } catch {
    // Anything not covered by a completed span will be downloaded.
  } finally {
    if (old) await old.close().catch(() => {})
  }
  return spans
}

async function macTransfer(ctx, cache, control) {
  const limit = ctx.info.size - TAIL
  if (!await receive(ctx, limit, ctx.info.size, true, true)) return false
  const reused = await copyMatching(ctx, cache, limit)
  const pending = []
  let offset = 0
  for (const [start, end] of [...reused, [limit, limit]]) {
    for (let at = offset; at < start; at += CHUNK) pending.push([at, Math.min(at + CHUNK, start)])
    offset = end
  }
  // Wait for all workers to stop before the file can be closed or retried.
  async function worker() {
    while (!ctx.signal.aborted && pending.length) {
      const [from, to] = pending.shift()
      try { await receive(ctx, from, to, true) }
      catch (err) { control.abort(err) }
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, pending.length) }, worker))
  if (ctx.signal.aborted) throw ctx.signal.reason
  return reused.length > 0
}

async function remember(file, cache) {
  // The OS can reclaim this cache in its temporary directory. Keep one ZIP
  // per architecture. A hardlink avoids a second full copy on disk.
  const dir = path.dirname(cache)
  const link = file + ".cache"
  try {
    await fsp.mkdir(dir, { recursive: true, mode: 0o700 })
    if (!await cacheAvailable(dir)) return
    await fsp.link(file, link)
    await fsp.rename(link, cache)
  } catch {
    await fsp.unlink(link).catch(() => {})
  }
}

async function downloadAsset(info, temp, fetch, onProgress = () => {}) {
  validateAsset(info)
  const dir = await fsp.mkdtemp(path.join(temp, "kadai-update-"))
  const part = path.join(dir, "download.part")
  const file = path.join(dir, info.name)
  const mac = info.name.endsWith(".zip")
  const cache = path.join(temp, "kadai-dashboard-update", info.name)
  async function transfer(ranges) {
    const control = new AbortController()
    const out = await fsp.open(part, "wx+", 0o600)
    let got = 0, last = -1, reused = false
    function progress(bytes) {
      got += bytes
      const pct = Math.min(99, Math.floor(got * 100 / info.size))
      if (pct !== last) onProgress(last = pct)
    }
    try {
      const ctx = { info, out, fetch, progress, signal: control.signal }
      if (ranges) reused = await macTransfer(ctx, cache, control)
      else await receive(ctx, 0, info.size)
      await out.sync()
    } finally {
      await out.close()
    }
    if (!await digestMatches(part, info)) {
      if (reused) throw new TransferFailure("古い更新ファイルを再利用できませんでした。")
      throw badDigest()
    }
  }
  try {
    const ranges = mac && info.size > 2 * TAIL
    try {
      await transfer(ranges)
    } catch (err) {
      if (!ranges || !(err instanceof TransferFailure)) throw err
      // Unsupported or interrupted ranges, or stale cached bytes: one clean
      // full download. Never retry a file that failed local disk I/O.
      await fsp.unlink(part)
      onProgress(0)
      await transfer(false)
    }
    await fsp.rename(part, file)
    if (mac) await remember(file, cache)
    onProgress(100)
    return file
  } catch (err) {
    await fsp.rm(dir, { recursive: true, force: true }).catch(() => {})
    throw err
  }
}

module.exports = { validateAsset, verifyForInstall, downloadAsset }
