const { test } = require("node:test")
const assert = require("node:assert/strict")
const vm = require("node:vm")
const fs = require("node:fs")
const { applySafety } = require("../ai-safety")

// Exercise the embedded functions in a new page context. No account, browser,
// school data or copy of the dashboard template is required in CI.
const source = fs.readFileSync(require.resolve("../ai-safety"), "utf8")
function page() {
  const requests = [], saved = [], messages = []
  class Node {
    constructor(tag) { this.tag = tag; this.children = [] }
    append(...nodes) { this.children.push(...nodes) }
    prepend(...nodes) { this.children.unshift(...nodes) }
    replaceChildren() { this.children.length = 0 }
    setAttribute(key, value) { this[key] = value }
    showModal() { nodes.dialog = this }
    close(value) { this.returnValue = value; this.onclose() }
    remove() { delete nodes.dialog }
    focus() {}
    dispatchEvent() {}
    all() { return [this, ...this.children.flatMap(n => n.all())] }
  }
  const nodes = {
    "ai-model": { value: "gemini", selectedOptions: [{ textContent: "Gemini" }] },
    "ai-text": Object.assign(new Node("textarea"), { value: "" }),
    "ai-task": new Node("div"),
  }
  const app = {
    module: {}, setTimeout: (...args) => setTimeout(...args).unref(), clearTimeout, queueMicrotask, Event,
    document: { createElement: tag => new Node(tag), getElementById: id => nodes[id], body: new Node("body") },
    PC: { save(req) { saved.push(req); return { ok: false } } },
    safe: String, ext: () => ".pdf", acPref: () => false, KIND_JA: { pdf: "PDF" },
    AI: { cur: "demo", imgs: [] }, TASK: {}, aiRenderImgs() {},
    aiToast: m => messages.push(m), toast: m => messages.push(m),
    google: { script: { get run() {
      return {
        withSuccessHandler(f) { this.done = f; return this },
        withFailureHandler(f) { this.fail = f; return this },
        aiTaskCtx(course, id, plain) { requests.push({ ...this, plain, id }) },
      }
    } } },
  }
  app.window = app
  const begin = vm.runInNewContext(source + "\ninstallMaterialPicker()", app)
  const task = { id: "1", courseId: "c", courseName: "Test" }
  const guide = { id: "1", kind: "pdf", from: "先生の資料", name: "同名.pdf", data: "YQ==" }
  const mine = { ...guide, id: "2", from: "自分の提出物", data: "Yg==" }
  const answer = (files = [guide, mine]) => requests.at(-1).done({ ok: true, title: "課題", desc: "本文", files })
  const click = name => nodes["ai-task"].all().find(n => n.textContent === name || n["aria-label"] === name).onclick()
  async function select() {
    const first = begin(task)
    assert.equal(requests.at(-1).plain, true)
    answer()
    await first
    assert.equal(app.TASK.data.files.length, 0)
    const choosing = app.aiPickTaskMaterials()
    assert.equal(requests.at(-1).plain, false)
    answer()
    const boxes = nodes.dialog.all().filter(n => n.tag === "input")
    assert.equal(boxes.length, 2)
    assert(boxes.every(n => !n.checked))
    boxes.forEach(n => { n.checked = true })
    nodes.dialog.close("yes")
    await choosing
    assert.equal(app.TASK.data.files.length, 2)
  }
  return { app, task, guide, mine, nodes, requests, saved, messages, begin, answer, click, select }
}

test("unknown or partially matched HTML is left intact", () => {
  for (const input of ["", "function aiSend() {}", "window.AITASK = TASK", "function aiSend() { function aiSend() {"])
    assert.equal(applySafety(input), input)
})

test("the newest assignment wins after cancellation and a delayed reply", async () => {
  const { app, task, begin, requests, click, answer } = page()
  const first = begin(task)
  click("中止")
  assert.equal(await first, false)
  click("再試行")
  const last = begin({ ...task, id: "2" })
  answer()
  requests[0].fail()
  requests[1].done({ ok: true, title: "late", files: [] })
  assert.equal(await last, true)
  assert.equal(app.TASK.data.title, "課題")
  assert.equal(app.TASK.a.id, "2")
})

test("an excluded file never returns on refresh, including after identity or origin changes", async () => {
  const { app, select, click, answer, guide, mine, saved } = page()
  await select()
  click("同名.pdfを送信対象から外す")
  const refresh = click("最新にする")
  answer([guide, { ...mine, from: guide.from }, { ...mine, id: "new" }])
  assert.equal(await refresh, false)
  assert.equal(app.TASK.data.files.length, 0)
  assert.equal(saved.length, 0)
})

test("cancel and stale confirmations block sending, own submission expires after one question", async () => {
  const { app, select, nodes, answer, saved } = page()
  await select()
  for (const choice of ["cancel", "stale", "yes"]) {
    const pending = app.aiReviewQuestion()
    answer()
    await new Promise(resolve => setImmediate(resolve))
    if (choice === "stale") nodes["ai-text"].value = "edited"
    nodes.dialog.close(choice === "cancel" ? "" : "yes")
    assert.equal(await pending, choice === "yes")
  }
  const context = app.aiReviewSnapshot()
  assert.equal(context.selected.length, 1)
  assert(!JSON.stringify(context).includes("Yg=="))
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(app.TASK.data.files.length, 1)
  assert.equal(saved.length, 0)
})

test("PC copying requires opt-in, avoids overwrites and reports partial failure", async () => {
  const { app, select, saved, messages } = page()
  app.aiShouldKeepSelected = () => true
  await select()
  assert.equal(saved.length, 0)
  app.aiReviewSnapshot()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(saved.length, 3)
  assert(saved.every(f => f.keep))
  assert.match(messages.at(-1), /保存できなかった/)
})

test("switching the CLI account during review requires a fresh confirmation", async () => {
  const { app, nodes, select, answer } = page()
  await select()
  nodes["ai-model"].value = "cli:codex"
  app.aiCurrentAccountRevision = () => 1
  const pending = app.aiReviewQuestion()
  answer()
  await new Promise(resolve => setImmediate(resolve))
  app.aiCurrentAccountRevision = () => 2
  nodes.dialog.close("yes")
  assert.equal(await pending, false)
})

test("retry restores into a blank draft without replacing later text or images", () => {
  const { app, nodes } = page()
  const input = nodes["ai-text"], question = { text: "original", imgs: [] }
  input.value = "draft"
  app.aiRetry(question)
  assert.equal(input.value, "draft")
  input.value = ""
  app.AI.imgs = [{}]
  app.aiRetry(question)
  assert.equal(input.value, "")
  assert.equal(app.AI.imgs.length, 1)
  app.AI.imgs = []
  app.aiRetry(question)
  assert.equal(input.value, "original")
})
