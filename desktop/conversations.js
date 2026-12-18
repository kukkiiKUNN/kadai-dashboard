const fs = require("node:fs")
const path = require("node:path")
const { createHash, randomUUID } = require("node:crypto")

// Scope the file to the authenticated dashboard user, never a renderer-supplied path.
function account(html) {
  try {
    const config = JSON.parse(html.match(/^let CONFIG = (\{.*\});/m)[1])
    if (config.userCode && config.userEmail)
      return createHash("sha256").update(JSON.stringify([config.userCode, config.userEmail])).digest("hex")
  } catch {}
  return null
}
function comparable(m) {
  return m.t.replace(/^\[課題の資料つき\] /,"").replace(/^📷\[画像\d+枚\] /,"")
}
function same(a,b) {
  if (!a || a.r !== b.r) return false
  const x = comparable(a), y = comparable(b)
  return x === y || (b.t.length >= 1200 && x.startsWith(y))
}
// The server retains only a sliding window. Local-only turns can occur
// anywhere in it after a failed upload. Match complete turns in order and
// consume each occurrence once, so a repeated question still keeps its answer.
function merge(local, remote) {
  const rows = remote.filter(m => ["u","a"].includes(m?.r) && typeof m.t === "string").map(({r,t}) => ({r,t}))
  let next = 0
  for (let i = 0; i < local.length && next < rows.length; i++) {
    if (!same(local[i],rows[next])) continue
    if (rows[next].r === "u" && rows[next+1]?.r === "a") {
      if (!same(local[i+1],rows[next+1])) continue
      i++
      next++
    }
    next++
  }
  return next === rows.length ? local : local.concat(rows.slice(next))
}
function archive(root, owner) {
  const dir = owner && path.join(root,"conversations",owner)
  function file(id) {
    if (!dir || !/^\d{1,24}$/.test(String(id))) throw Error("会話の保存先を確認できません")
    return path.join(dir, String(id)+".json")
  }
  function load(id) {
    const f = file(id)
    if (!fs.existsSync(f)) return []
    return parse(id,fs.readFileSync(f,"utf8"))
  }
  function parse(id,text) {
    const data = JSON.parse(text)
    if (data.id !== id || !Array.isArray(data.messages) ||
        !data.messages.every(m => (m?.r==="a" || m?.r==="u") && typeof m.t==="string")) throw Error("会話ファイルが破損しています")
    return data.messages
  }
  function save(id,messages) {
    const f = file(id), tmp = f+"."+randomUUID()
    fs.mkdirSync(dir,{recursive:true,mode:0o700})
    try {
      fs.writeFileSync(tmp,JSON.stringify({version:1,id,messages},null,2),{mode:0o600,flag:"wx",flush:true})
      fs.renameSync(tmp,f)
    } finally { fs.rmSync(tmp,{force:true}) }
    return messages
  }
  return {
    file,load,
    // Seed only the conversations returned by the authenticated list call.
    // Bound initial IPC size. Larger histories still load on first access.
    async prime(chats) {
      let remaining = 8 * 1024 * 1024
      for (const chat of chats) {
        try {
          const f = file(chat.id)
          const info = await fs.promises.lstat(f)
          if (!info.isFile() || info.size > remaining) continue
          const rows = parse(chat.id,await fs.promises.readFile(f,"utf8"))
          chat.localRows = rows
          remaining -= info.size
        } catch { /* Missing or unreadable: use the regular history request. */ }
      }
    },
    sync(id,remote) {
      const rows = load(id), merged = merge(rows,remote)
      return merged === rows && fs.existsSync(file(id)) ? rows : save(id,merged)
    },
    append(id,model,question,answer) {
      if (typeof question !== "string" || !answer || typeof answer !== "string") throw Error("会話を確認できません")
      const at = new Date().toISOString()
      save(id,load(id).concat([{r:"u",t:question,at},{r:"a",t:answer,model,at}]))
    },
    remove(id) { fs.rmSync(file(id),{force:true}) }
  }
}
module.exports = { account, archive, merge }
