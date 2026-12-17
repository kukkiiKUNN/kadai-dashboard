const { test } = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const { createHash } = require("node:crypto")
const { validateAsset, verifyForInstall, downloadAsset } = require("../update-transfer")
const bytes = Buffer.from("fake installer data")
function asset(body = bytes, name = "KadaiDashboard-win-setup.exe") {
  return { name, size: body.length, digest: "sha256:" + createHash("sha256").update(body).digest("hex") }
}
function folder(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "test-kadai-transfer-"))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return dir
}

test("release assets require a SHA-256, valid size and expected filename", () => {
  for (const digest of [undefined, "", true, "sha1:" + "0".repeat(64), "sha256:abcd", "sha256:" + "g".repeat(64)]) {
    assert.throws(() => validateAsset({ ...asset(), digest }), /SHA-256/)
  }
  for (const size of [0, 1.4, -1, NaN, Infinity, 2 ** 36]) assert.throws(() => validateAsset({ ...asset(), size }))
  assert.throws(() => validateAsset({ ...asset(), name: "../KadaiDashboard-win-setup.exe" }))
  for (const name of ["KadaiDashboard-win-setup.exe", "KadaiDashboard-mac-arm64.zip", "KadaiDashboard-mac-x64.zip"]) {
    assert.doesNotThrow(() => validateAsset({ ...asset(), name }))
  }
})

test("Windows download is a single request, verified before 100% and rechecked on install", async t => {
  const dir = folder(t), seen = []
  let requests = 0
  const file = await downloadAsset(asset(), dir, async (_, opts) => {
    requests++
    assert.equal(opts.headers.Range, undefined)
    return new Response(bytes)
  }, pct => seen.push(pct))
  assert.equal(requests, 1)
  assert.deepEqual(fs.readFileSync(file), bytes)
  assert.equal(seen.at(-1), 100)
  verifyForInstall(file, { file, ...asset() })
  fs.writeFileSync(file, Buffer.alloc(bytes.length))
  assert.throws(() => verifyForInstall(file, { file, ...asset() }), /SHA-256/)
  assert.throws(() => verifyForInstall(file, null), /SHA-256/)
})

test("incorrect digest, truncated, oversized or failed downloads leave no installable file", async t => {
  const dir = folder(t), seen = []
  for (const respond of [
    () => new Response(Buffer.alloc(bytes.length)),
    () => new Response(bytes.subarray(1)),
    () => new Response(Buffer.concat([bytes, bytes])),
    () => new Response(bytes, { headers: { "Content-Length": "1" } }),
    () => new Response(bytes, { status: 404 }),
    () => new Response(new ReadableStream({ start(c) { c.error(Error("closed")) } })),
    () => { throw new Error("offline") }
  ]) {
    await assert.rejects(downloadAsset(asset(), dir, async () => respond(), pct => seen.push(pct)))
    assert.deepEqual(fs.readdirSync(dir), [])
    assert(!seen.includes(100))
  }
})

const macName = "KadaiDashboard-mac-arm64.zip"
// A small standard ZIP with a shifted but identical large middle entry.
function macZip(version) {
  const files = [Buffer.from(version), Buffer.alloc(300000, 72), Buffer.alloc(340000, version.length)]
  const local = [], central = []
  let offset = 0
  for (const [i, data] of files.entries()) {
    const name = Buffer.from("item-" + i)
    const crc = require("node:zlib").crc32(data)
    const h = Buffer.alloc(30), c = Buffer.alloc(46)
    h.writeUInt32LE(0x04034b50)
    h.writeUInt16LE(20, 4)
    h.writeUInt32LE(crc, 14)
    h.writeUInt32LE(data.length, 18)
    h.writeUInt32LE(data.length, 22)
    h.writeUInt16LE(name.length, 26)
    c.writeUInt32LE(0x02014b50)
    c.writeUInt16LE(20, 4)
    h.copy(c, 6, 4, 30)
    c.writeUInt32LE(offset, 42)
    offset += h.length + name.length + data.length
    local.push(h, name, data)
    central.push(c, name)
  }
  const index = Buffer.concat(central)
  const footer = Buffer.alloc(22)
  footer.writeUInt32LE(0x06054b50)
  footer.writeUInt16LE(files.length, 8)
  footer.writeUInt16LE(files.length, 10)
  footer.writeUInt32LE(index.length, 12)
  footer.writeUInt32LE(offset, 16)
  return Buffer.concat([...local, index, footer])
}

function server(body, counts, fallback = body) {
  return async (_, opts) => {
    const range = opts.headers.Range
    if (!range) {
      counts.full++
      return new Response(fallback)
    }
    const [a, b] = range.slice(6).split("-").map(Number)
    counts.received += b + 1 - a
    return new Response(body.subarray(a, b + 1), {
      status: 206, headers: { "Content-Range": "bytes " + a + "-" + b + "/" + body.length }
    })
  }
}

test("Mac reuses shifted identical payloads, with SHA-256 over the entire new ZIP", {skip: process.platform === "win32"}, async t => {
  const dir = folder(t), old = macZip("a"), body = macZip("bb")
  await downloadAsset(asset(old, macName), dir, async () => new Response(old))
  const counts = { full: 0, received: 0 }
  const file = await downloadAsset(asset(body, macName), dir, server(body, counts))
  assert(fs.readFileSync(file).equals(body))
  assert.equal(counts.full, 0)
  assert.equal(counts.received, body.length - 300000)
})

test("Mac rejects stale cache bytes, retries from scratch once and still refuses an incorrect digest", {skip: process.platform === "win32"}, async t => {
  const dir = folder(t), old = macZip("a"), body = macZip("bb")
  const cache = path.join(dir, "kadai-dashboard-update")
  fs.mkdirSync(cache, { mode: 0o700 })
  old[25000] ^= 1
  fs.writeFileSync(path.join(cache, macName), old)
  for (const clean of [false, true]) {
    const counts = { full: 0, received: 0 }, seen = []
    const fetch = server(body, counts, clean ? body : Buffer.alloc(body.length))
    const get = downloadAsset(asset(body, macName), dir, fetch, p => seen.push(p))
    if (clean) {
      assert(fs.readFileSync(await get).equals(body))
      assert.deepEqual(seen.filter(p => p === 100), [100])
    } else {
      await assert.rejects(get, /SHA-256/)
      assert.deepEqual(fs.readdirSync(dir), ["kadai-dashboard-update"])
      assert(!seen.includes(100))
    }
    assert.equal(counts.received, body.length - 300000)
    assert.equal(counts.full, 1)
  }
})

test("Mac tolerates unsupported, ignored and malformed ranges without accepting partial files", async t => {
  const dir = folder(t), body = macZip("ccc")
  for (const status of [200, 206, 416]) {
    let calls = 0
    const file = await downloadAsset(asset(body, macName), dir, async (_, opts) => {
      calls++
      if (!opts.headers.Range) return new Response(body)
      return new Response(body, { status, headers: { "Content-Range": "bytes 0-12/13" } })
    })
    assert.equal(calls, status === 200 ? 1 : 2)
    assert(fs.readFileSync(file).equals(body))
  }
})

// Exercise the public API without loading Electron, starting an installer or
// fetching from GitHub. Mac swap tests only move test directories on disk.
function updaterHarness(dir, platform, spawn, execFileSync) {
  const target = path.join(dir, "Sample App.app")
  const name = platform === "darwin" ? macName : "KadaiDashboard-win-setup.exe"
  const release = {
    tag_name: "v1.2.3", assets: [{ ...asset(bytes, name),
      browser_download_url: "https://github.com/kukkiiKUNN/kadai-dashboard/releases/download/v1.2.3/" + name }]
  }
  const module = {exports: {}}
  require("node:vm").runInNewContext(fs.readFileSync(require.resolve("../updater"), "utf8"), {
    module, AbortSignal,
    process: { platform, arch: "arm64", env: {}, execPath: path.join(target, "Contents/MacOS/KadaiDashboard"), pid: 2147483647 },
    require(name) {
      if (name === "electron") return {
        app: { getPath: () => dir, getVersion: () => "1.0.9", isPackaged: true },
        net: { fetch: async url => url.startsWith("https://api.github.com/") ? Response.json(release) : new Response(bytes) }
      }
      if (name === "child_process") return {spawn, execFileSync}
      if (name === "./update-transfer") return require("../update-transfer")
      return require(name)
    }
  })
  return { updater: module.exports, release, target }
}

test("only a trusted GitHub release URL and a verified Windows file can start an installer", async t => {
  const dir = folder(t)
  let exe
  const { updater, release } = updaterHarness(dir, "win32", file => {
    exe = file
    return { pid: 1, on() {}, unref() {} }
  })
  const info = await updater.check()
  const file = await updater.download(info)
  assert.throws(() => updater.install(file + ".other"), /SHA-256/)
  assert.equal(exe, undefined)
  const second = await updater.download(info)
  updater.install(second)
  assert.equal(exe, second)
  assert.throws(() => updater.install(second), /SHA-256/)
  release.assets[0].browser_download_url += "?unexpected"
  await assert.rejects(updater.check(), /配布先/)
  delete release.assets[0].digest
  await assert.rejects(updater.check(), /SHA-256/)
})

test("Mac verifies before staging, swaps atomically per move and restores the old app on failure", {skip: process.platform === "win32"}, async t => {
  for (const failure of ["signature", "move", "launch", "none"]) {
    const dir = folder(t)
    let args, checked = false
    const { updater, target } = updaterHarness(dir, "darwin", (exe, argv) => {
      assert(checked)
      assert.equal(exe, "/bin/sh")
      args = argv
      return { pid: 1, on() {}, unref() {} }
    }, (tool, argv) => {
      if (tool === "/usr/bin/ditto") {
        const bundle = path.join(argv.at(-1), "KadaiDashboard.app")
        fs.mkdirSync(bundle)
        fs.writeFileSync(path.join(bundle, "version"), "new")
      } else {
        assert.equal(tool, "/usr/bin/codesign")
        if (failure === "signature") throw Error("signature")
        checked = true
      }
    })
    fs.mkdirSync(target)
    fs.writeFileSync(path.join(target, "version"), "old")
    fs.writeFileSync(target + ".new", "unrelated")
    const file = await updater.download(await updater.check())
    if (failure === "signature") {
      assert.throws(() => updater.install(file), /signature/)
      assert.equal(args, undefined)
    } else {
      updater.install(file)
      // No real app launch. Run only the swap in the fixture with open stubbed.
      const stage = args[4]
      assert.equal(path.dirname(stage), dir)
      assert.equal(args[3], target)
      if (failure === "move") fs.rmSync(path.join(stage, "payload"), { recursive: true })
      args[1] = args[1].replaceAll("/usr/bin/open", failure === "launch" ? "false" : "true")
      const result = require("node:child_process").spawnSync("/bin/sh", args, { timeout: 5000 })
      assert.equal(result.status, failure === "none" ? 0 : 1)
    }
    assert.equal(fs.readFileSync(path.join(target, "version"), "utf8"), failure === "none" ? "new" : "old")
    assert.equal(fs.readFileSync(target + ".new", "utf8"), "unrelated")
    assert(!fs.existsSync(file))
    assert(!fs.readdirSync(dir).some(name => name.startsWith(".kadai-update-")))
  }
})

test("duplicate manual checks and stale background results cannot replace a confirmed update", async () => {
  const source = fs.readFileSync(require.resolve("../main"), "utf8")
  const checks = [], prompts = [], downloads = []
  let installed = 0
  const context = {
    update: null, updating: false, quitting: false, win: null, toBar() {},
    dialog: { showMessageBox: () => new Promise(resolve => prompts.push(resolve)) },
    updater: {
      check: () => new Promise(resolve => checks.push(resolve)),
      download: async info => { downloads.push(info.ver); return "file" },
      install: () => { installed++ }
    },
    app: { quit() {} }
  }
  require("node:vm").runInNewContext(source.slice(
    source.indexOf("let checkingUpdate = null"), source.indexOf("function makeMenu()")
  ), context)
  const pending = context.checkUpdate(false)
  await context.checkUpdate(true)
  await context.checkUpdate(true)
  assert.equal(checks.length, 1)
  checks[0]({ ver: "1.0.11" })
  await context.startUpdate()
  await context.checkUpdate(true)
  assert.equal(prompts.length, 1)
  prompts[0]({ response: 1 })
  await pending
  assert.equal(context.updating, false)
  assert.equal(downloads.length, 0)
  const stale = context.checkUpdate(false)
  const retry = context.startUpdate()
  checks[1]({ ver: "1.0.12" })
  await stale
  prompts[1]({ response: 0 })
  await retry
  assert.deepEqual(downloads, ["1.0.11"])
  assert.equal(context.update.ver, "1.0.11")
  assert.equal(installed, 1)
})
