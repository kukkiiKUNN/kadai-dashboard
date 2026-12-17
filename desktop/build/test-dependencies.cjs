// Smoke-test the two legacy consumers against the current glob API.
const fs = require("node:fs")
const path = require("node:path")
const os = require("node:os")
const assert = require("node:assert/strict")
const { promisify } = require("node:util")
const asar = require("@electron/asar")
const rimraf = promisify(require("rimraf"))

async function check() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kadai-check-"))
  try {
    const src = path.join(dir, "src")
    fs.mkdirSync(src)
    fs.writeFileSync(path.join(src, "資料.txt"), "テスト")
    fs.writeFileSync(path.join(src, "skip.txt"), "skip")
    const archive = path.join(dir, "test.asar")
    await asar.createPackageWithOptions(src, archive, { globOptions: { ignore: "**/skip.txt" } })
    assert.equal(asar.extractFile(archive, "資料.txt").toString(), "テスト")
    assert.equal(asar.listPackage(archive).length, 1)
    await rimraf(path.join(src, "*.txt"))
    assert.equal(fs.readdirSync(src).length, 0)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

check().catch(error => { console.error(error); process.exitCode = 1 })
