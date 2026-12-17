const { test } = require("node:test")
const assert = require("node:assert/strict")
const { createAccounts, claudeStatus, codexStatus } = require("../accounts")
const signedIn = { loggedIn: true, email: "a@example.invalid", authMethod: "claude.ai", subscriptionType: "Pro" }
const response = (s) => ({ code: 0, out: JSON.stringify(s) })
const chatgpt = { email: signedIn.email, type: "chatgpt", planType: "plus" }
const limit = (usedPercent) => ({
  rateLimits: { primary: { usedPercent, windowDurationMins: 300, resetsAt: 2000000000 } },
})
function fixture(approve = true) {
  let data = {},
    user = { ...signedIn }
  const calls = []
  const auth = createAccounts({
    findOne: async (t) => "/mock/" + t,
    getPath: async () => "/mock",
    read: () => data,
    write: (v) => {
      data = v
    },
    confirm: async () => approve,
    inspect: async () => codexStatus(chatgpt, limit(42)),
    exec: async (exe, args) => {
      calls.push(args)
      if (args[1] === "login") user = { ...signedIn }
      if (args[1] === "logout") user = { loggedIn: false }
      return response(user)
    },
  })
  return {
    auth,
    calls,
    save: () => data,
    set: (v) => {
      user = v
    },
  }
}
test("absent, expired, API-only and invalid CLI status cannot enable an account", () => {
  for (const fake of [
    { loggedIn: false },
    {},
    { ...signedIn, authMethod: "api_key" },
    { ...signedIn, loginExpiresAt: "2000-01-01" },
  ])
    assert.notEqual(claudeStatus(response(fake)).state, "ready")
  assert.equal(claudeStatus({ code: 0, out: "bad message" }).state, "unknown")
  assert.equal(codexStatus(null).state, "signedOut")
  assert.equal(codexStatus({ type: "apiKey" }).state, "other")
  assert.equal(codexStatus(chatgpt).state, "unknown")
  assert.equal(codexStatus(chatgpt, limit(100)).state, "limited")
  assert.equal(codexStatus(chatgpt, limit(32)).limits[0].used, 32)
})
test("confirmation and tool/action allowlists gate account changes", async () => {
  const { auth, calls } = fixture(false)
  for (const [t, a] of [
    ["claude", "logout"],
    ["codex", "login"],
    ["other", "login"],
    ["claude", "bad"],
    ["__proto__", "logout"],
  ])
    assert.equal((await auth.change(t, a)).ok, false)
  assert.equal(calls.length, 0)
})
test("login, logout, and preflight after an external sign-out", async () => {
  const { auth, calls, set } = fixture()
  assert.equal((await auth.change("claude", "logout")).ok, true)
  assert.equal((await auth.status("claude")).state, "signedOut")
  assert.equal((await auth.change("claude", "login")).ok, true)
  assert.equal((await auth.status("claude")).state, "ready")
  assert.deepEqual(
    calls.filter((a) => a[1] !== "status"),
    [
      ["auth", "logout"],
      ["auth", "login"],
    ],
  )
  set({ loggedIn: false })
  assert.equal((await auth.withAccount("claude", () => assert.fail("must not send"))).ok, false)
})
test("successful responses counted by tool and account, no raw account data stored", async () => {
  const { auth, save, set } = fixture()
  const answer = async () => ({ ok: true })
  await auth.status("claude")
  await auth.withAccount("claude", answer)
  await auth.withAccount("claude", () => ({ ok: false }))
  assert.deepEqual((await auth.status("claude")).usage, { today: 1, week: 1 })
  assert.equal((await auth.status("codex")).usage.today, 0)
  set({ ...signedIn, email: "b@example.invalid" })
  assert.equal((await auth.withAccount("claude", answer)).ok, false)
  assert.equal((await auth.status("claude")).usage.today, 0)
  assert(!JSON.stringify(save()).includes("@"))
})
test("cannot log out during a pending answer", async () => {
  const { auth } = fixture()
  await auth.status("codex")
  const request = auth.withAccount("codex", async () => ({ ok: true }))
  assert.equal((await auth.change("codex", "logout")).ok, false)
  assert((await request).ok)
})
test("switching between identically masked accounts invalidates the visible selection", async () => {
  const { auth, set } = fixture()
  set({ ...signedIn, email: "abcd@example.invalid" })
  const before = await auth.status("claude")
  assert.equal(before.revision, (await auth.status("claude")).revision)
  set({ ...signedIn, email: "abdc@example.invalid" })
  const after = await auth.status("claude")
  assert.equal(before.email, after.email)
  assert.notEqual(before.revision, after.revision)
  assert.equal(after.key, undefined)
})
