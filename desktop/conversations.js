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
// Find the last matching server window. Server history may be older than our local answers.
function merge(local, remote) {
  const rows = remote.filter(m => ["u","a"].includes(m?.r) && typeof m.t === "string").map(({r,t}) => ({r,t}))
  if (!rows.length) return local
  for (let end = local.length; end >= rows.length; end--) {
    const n = Math.min(end,rows.length)
    if (rows.every((m,i) => i < rows.length-n || same(local[end-rows.length+i],m))) return local
  }
  for (let n = Math.min(rows.length,local.length); n > 0; n--) {
    if (rows.slice(0,n).every((m,i) => same(local[local.length-n+i],m))) return local.concat(rows.slice(n))
  }
  return local.concat(rows)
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
