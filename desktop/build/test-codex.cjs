const { test } = require("node:test")
const assert = require("node:assert/strict")
const { PassThrough } = require("node:stream")
const { EventEmitter } = require("node:events")
const { runCodex, permissions, appRequest } = require("../codex")
const request = (id = "example.viewer", riskLevel = "low") => ({
  threadId: "t",
  turnId: "u",
  serverName: "cua_repl",
  mode: "form",
  requestedSchema: { type: "object", properties: {} },
  _meta: {
    connector_name: "Computer Use",
    codex_approval_kind: "mcp_tool_call",
    tool_name: "get_app_state",
    riskLevel,
    tool_params: { app: id },
    tool_params_display: [{ name: "app", value: "Viewer" }],
  },
})
function setup(mode, answer = "allow") {
  const ctrl = new AbortController(),
    calls = [],
    states = []
  const options = {
    mode,
    signal: ctrl.signal,
    confirm: async (app, full) => {
      calls.push([app.id, full])
      return answer
    },
    status: (s) => states.push(s),
  }
  return { calls, states, ctrl, options, ask: permissions(options) }
}

test("off, deny, allow and new question", async () => {
  const off = setup("off")
  assert(!(await off.ask(request())))
  assert.equal(off.calls.length, 0)
  const deny = setup("ask", "deny")
  assert(!(await deny.ask(request())))
  assert(!(await deny.ask(request())))
  assert.equal(deny.calls.length, 1)
  for (let i = 0; i < 2; i++) {
    const ask = setup("ask")
    assert(await ask.ask(request()))
    assert(await ask.ask(request()))
    assert(await ask.ask(request("example.other")))
    assert.deepEqual(ask.calls, [
      ["example.viewer", false],
      ["example.other", false],
    ])
  }
})
test("full requires a native decision, only for regular per-app requests", async () => {
  const full = setup("full", "full")
  assert(await full.ask(request()))
  assert(await full.ask(request("example.other")))
  assert.deepEqual(full.calls, [["example.viewer", true]])
  assert(!(await full.ask(request("example.other", "high"))))
  assert.equal(full.calls.length, 2)
  const ask = setup("ask", "full")
  assert(!(await ask.ask(request())))
  const once = setup("full", "allow")
  await once.ask(request())
  await once.ask(request("example.other"))
  assert.equal(once.calls.length, 2)
  full.ctrl.abort()
  assert(!(await full.ask(request())))
})
test("unrelated requests cannot inherit a grant", async () => {
  const full = setup("full", "full")
  await full.ask(request())
  for (const alter of [
    (q) => (q.serverName = "other"),
    (q) => (q.mode = "url"),
    (q) => (q._meta.tool_name = "file"),
    (q) => (q._meta.tool_params.extra = true),
    (q) => (q.requestedSchema.properties.x = { type: "string" }),
    (q) => (q._meta.tool_params.app = "misleading\nname"),
    (q) => (q._meta.tool_params_display[0].value = "\u202eX"),
  ]) {
    const q = request()
    alter(q)
    assert(!appRequest(q))
    assert(!(await full.ask(q)))
  }
  assert.equal(full.calls.length, 1)
})
function simulate(mode, answer) {
  const proc = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    kill() {
      this.killed = true
    },
  })
  const access = setup(mode, answer)
  const sent = []
  proc.stdin.on("data", (b) => sent.push(JSON.parse(b.toString())))
  const result = runCodex("codex", ".", "テスト", false, {}, access.options, (_exe, args) => {
    assert(!args.includes("danger-full-access"))
    return proc
  })
  const emit = (data) => proc.stdout.write(JSON.stringify(data) + "\n")
  emit({ id: 1, result: {} })
  emit({ id: 2, result: { thread: { id: "t" } } })
  emit({ id: 3, result: { turn: { id: "u" } } })
  assert.equal(sent[2].params.sandbox, "read-only")
  assert.equal(sent[2].params.ephemeral, true)
  return { emit, result, access, proc, sent }
}
test("app-server replies, no unrelated escalation, last response", async () => {
  const { emit, result, proc, sent } = simulate("ask", "allow")
  emit({ id: 10, method: "mcpServer/elicitation/request", params: request() })
  emit({ id: 11, method: "item/commandExecution/requestApproval", params: {} })
  emit({ id: 12, method: "item/permissions/requestApproval", params: {} })
  await new Promise((r) => setImmediate(r))
  assert.deepEqual(
    sent.slice(-3).map((m) => m.result),
    [{ action: "accept", content: {} }, { decision: "decline" }, { permissions: {}, scope: "turn" }],
  )
  emit({
    method: "item/completed",
    params: { threadId: "t", turnId: "u", item: { type: "agentMessage", text: "完了" } },
  })
  emit({ method: "turn/completed", params: { threadId: "t", turn: { id: "u", status: "completed" } } })
  assert.equal((await result).out, "完了")
  assert(proc.killed)
})
test("expired or foreign turns rejected, no accept after stop", async () => {
  let resolve
  const { emit, access, sent, result, proc } = simulate(
    "full",
    new Promise((r) => {
      resolve = r
    }),
  )
  emit({ id: 20, method: "mcpServer/elicitation/request", params: { ...request(), turnId: "other" } })
  emit({ id: 21, method: "mcpServer/elicitation/request", params: request() })
  await new Promise((r) => setImmediate(r))
  assert.equal(sent.at(-1).result.action, "decline")
  assert.equal(access.calls.length, 1)
  access.ctrl.abort()
  resolve("full")
  assert.match((await result).msg, /停止/)
  await new Promise((r) => setImmediate(r))
  assert(proc.killed)
  assert(!sent.find((m) => m.id === 21))
})
test("click after viewing the same app needs a valid active grant", async () => {
  const ask = setup("ask")
  assert(await ask.ask(request()))
  const click = request()
  click._meta.tool_name = "click"
  assert(await ask.ask(click))
  assert.equal(ask.calls.length, 1)
  click._meta.riskLevel = "high"
  assert(await ask.ask(click))
  assert.equal(ask.calls.length, 2)
  const deny = setup("ask", "deny")
  assert(!(await deny.ask(click)))
  assert(!(await deny.ask(request())))
  assert.equal(deny.calls.length, 1)
  ask.ctrl.abort()
  assert(!(await ask.ask(click)))
})
