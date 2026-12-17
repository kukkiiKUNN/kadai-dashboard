// No credentials or raw CLI responses are passed to the page or written to disk.
const { spawn } = require("node:child_process")
const { createInterface } = require("node:readline")
const { createHash } = require("node:crypto")
const os = require("node:os")
const names = { codex: "Codex", claude: "Claude Code" }
const valid = (t) => typeof t === "string" && Object.hasOwn(names, t)
function start(exe, args, env) {
  return spawn(exe, args, {
    cwd: os.homedir(),
    env,
    windowsHide: true,
    shell: process.platform === "win32" && /\.cmd$/i.test(exe),
  })
}
function command(exe, args, env, timeout, read = false) {
  return new Promise((resolve) => {
    const child = start(exe, args, env)
    let out = "",
      done = false
    const finish = (code) => {
      if (done) return
      done = true
      clearTimeout(timer)
      resolve({ code, out })
    }
    const timer = setTimeout(() => {
      finish(-1)
      child.kill()
    }, timeout)
    child.on("error", () => finish(-1)).on("close", finish)
    child.stderr.resume()
    child.stdout.setEncoding("utf8").on("data", (d) => {
      if (read && out.length < 32000) out += d
    })
    child.stdin.on("error", () => {})
    if (read) child.stdin.end()
  })
}
function account(tool, email, plan, limits = []) {
  if (
    typeof email !== "string" ||
    !email.includes("@") ||
    email.length > 254 ||
    /[\s\x00-\x1f\u202a-\u202e\u2066-\u2069]/u.test(email)
  )
    return { state: "unknown" }
  const key = createHash("sha256")
    .update(tool + "\n" + email.toLowerCase())
    .digest("hex")
  return { state: "ready", email, plan: typeof plan === "string" ? plan.slice(0, 32) : "", key, limits }
}
function claudeStatus({ code, out }) {
  let s
  try {
    s = JSON.parse(out)
  } catch {
    return { state: "unknown" }
  }
  if (s?.loggedIn === false) return { state: "signedOut" }
  if (s?.loggedIn !== true || code !== 0) return { state: "unknown" }
  if (s.authMethod !== "claude.ai" && s.authMethod !== "oauth") return { state: "other" }
  if (
    s.loginExpiresAt &&
    (!Number.isFinite(Date.parse(s.loginExpiresAt)) || Date.parse(s.loginExpiresAt) <= Date.now())
  )
    return { state: "expired" }
  return account("claude", s.email, s.subscriptionType)
}
function codexStatus(a, r) {
  if (!a) return { state: "signedOut" }
  if (a.type !== "chatgpt") return { state: "other" }
  const data = r?.rateLimitsByLimitId?.codex || r?.rateLimits
  const limits = [data?.primary, data?.secondary]
    .filter((x) => Number.isFinite(x?.usedPercent) && x.usedPercent >= 0 && x.usedPercent <= 100)
    .map((x) => ({
      used: x.usedPercent,
      mins: Number.isFinite(x.windowDurationMins) ? x.windowDurationMins : null,
      reset: Number.isFinite(x.resetsAt) ? x.resetsAt * 1000 : null,
    }))
  const acc = account("codex", a.email, a.planType, limits)
  if (!data || typeof data !== "object" || Array.isArray(data)) acc.state = "unknown"
  else if (data.rateLimitReachedType || limits.some((l) => l.used >= 100 && (!l.reset || l.reset > Date.now())))
    acc.state = "limited"
  return acc
}
function readCodex(exe, env) {
  return new Promise((resolve) => {
    const child = start(exe, ["app-server", "--stdio"], env)
    const lines = createInterface({ input: child.stdout })
    let done = false,
      a
    function finish(value) {
      if (done) return
      done = true
      clearTimeout(timer)
      lines.close()
      child.stdin.end()
      child.kill()
      resolve(value)
    }
    const fail = () => finish(codexStatus(a || { type: "chatgpt" }))
    const timer = setTimeout(fail, 8500)
    const send = (id, method, params) => child.stdin.write(JSON.stringify({ id, method, params }) + "\n")
    child.on("error", fail).on("close", fail)
    child.stderr.resume()
    child.stdin.on("error", fail)
    lines.on("line", (line) => {
      if (done) return
      try {
        const { id, result, method, error } = JSON.parse(line)
        if (method) return
        if (error) return fail()
        if (id === 1) {
          send(undefined, "initialized")
          send(2, "account/read", { refreshToken: false })
        } else if (id === 2) {
          if (!result || !("account" in result)) return fail()
          a = result.account
          if (a?.type !== "chatgpt") return finish(codexStatus(a))
          send(3, "account/rateLimits/read")
        } else if (id === 3) finish(codexStatus(a, result))
      } catch {
        fail()
      }
    })
    send(1, "initialize", {
      clientInfo: {
        name: "kadai_dashboard",
        title: "課題ダッシュボード",
        version: require("./package.json").version,
      },
      capabilities: {},
    })
  })
}
function day(offset = 0) {
  const d = new Date()
  d.setDate(d.getDate() - offset)
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].join("-")
}
function createAccounts({ findOne, getPath, read, write, confirm, exec = command, inspect = readCodex }) {
  const revision = new Map(),
    shown = new Map(),
    changing = new Set(),
    running = new Set(),
    pending = new Map()
  const config = async (tool) => {
    const exe = await findOne(tool)
    return { exe, env: { ...process.env, PATH: await getPath(), NO_COLOR: "1" } }
  }
  async function check(tool) {
    const { exe, env } = await config(tool)
    if (!exe) return { state: "missing" }
    const info =
      tool === "codex"
        ? await inspect(exe, env)
        : claudeStatus(await exec(exe, ["auth", "status", "--json"], env, 8000, true))
    return { ...info, exe }
  }
  function usage(key) {
    const days = (key && read()?.[key]) || {}
    const week = Array.from({ length: 7 }, (_, i) => days[day(i)] || 0)
    return { today: week[0], week: week.reduce((x, y) => x + y, 0) }
  }
  function record(key) {
    const all = read() || {}
    const days = all[key] || {}
    days[day()] = (days[day()] || 0) + 1
    all[key] = Object.fromEntries(
      Array.from({ length: 7 }, (_, i) => day(i))
        .filter((k) => days[k])
        .map((k) => [k, days[k]]),
    )
    write(all)
  }
  async function status(tool) {
    if (!valid(tool)) return { state: "unknown" }
    if (changing.has(tool)) return { state: "changing" }
    if (!pending.has(tool))
      pending.set(
        tool,
        check(tool)
          .catch(() => ({ state: "unknown" }))
          .finally(() => pending.delete(tool)),
      )
    const { exe, key, ...safe } = await pending.get(tool)
    if (changing.has(tool)) return { state: "changing" }
    if (safe.email) safe.email = safe.email.replace(/^(.{1,2})[^@]*@/u, "$1…@")
    // Distinguish different identities even if the masked addresses look identical.
    if (safe.state === "ready" && key) {
      if (shown.get(tool) !== key) revision.set(tool, (revision.get(tool) || 0) + 1)
      safe.revision = revision.get(tool)
      shown.set(tool, key)
    } else shown.delete(tool)
    return { ...safe, ...(key ? { usage: usage(key) } : {}) }
  }
  async function change(tool, action) {
    if (!valid(tool) || !["login", "logout"].includes(action)) return { ok: false }
    if (changing.has(tool) || running.has(tool))
      return { ok: false, msg: "処理中です。完了後にもう一度お試しください。" }
    changing.add(tool)
    try {
      if (pending.has(tool)) await pending.get(tool)
      const { exe, env } = await config(tool)
      if (!exe) return { ok: false, msg: names[tool] + " が見つかりません。" }
      if (!(await confirm(names[tool], action))) return { ok: false, cancelled: true }
      shown.delete(tool)
      const args = tool === "claude" ? ["auth", action] : [action]
      const r = await exec(exe, args, env, action === "login" ? 180000 : 15000)
      if (r.code !== 0)
        return { ok: false, msg: "手続きが完了しませんでした。公式CLIでログイン状態を確認してください。" }
      const info = await check(tool)
      const ok = action === "login" ? !!info.key : info.state === "signedOut"
      return ok ? { ok: true } : { ok: false, msg: "アカウントの変更を確認できません。再確認してください。" }
    } catch {
      return { ok: false, msg: "アカウントを変更できませんでした。" }
    } finally {
      changing.delete(tool)
    }
  }
  async function withAccount(tool, fn) {
    if (!valid(tool) || changing.has(tool) || running.has(tool))
      return { ok: false, msg: "このAIは現在使えません。" }
    running.add(tool)
    try {
      const s = await check(tool).catch(() => ({ state: "unknown" }))
      if (s.state !== "ready" || !s.key || s.key !== shown.get(tool))
        return {
          ok: false,
          unavailable: true,
          msg:
            s.state === "limited"
              ? "Codexの使用上限に達しています。"
              : "設定の「AIアカウント」でログイン状態を確認してください。",
        }
      const result = await fn(s.exe)
      if (result?.ok) {
        try {
          record(s.key)
        } catch {
          /* A usage counter must never discard an answer. */
        }
      }
      return result
    } finally {
      running.delete(tool)
    }
  }
  return { status, change, withAccount }
}
module.exports = { createAccounts, claudeStatus, codexStatus, readCodex }
