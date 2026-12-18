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
  if (a.mid && b.mid && !a.legacy) return a.mid === b.mid
  const x = comparable(a), y = comparable(b)
  return x === y || (b.t.length >= 1200 && x.startsWith(y))
}
// The server retains only a sliding window. Local-only turns can occur
// anywhere in it after a failed upload. Match complete turns in order and
// consume each occurrence once, so a repeated question still keeps its answer.
function merge(local, remote) {
  const rows = remote.filter(m => ["u","a"].includes(m?.r) && typeof m.t === "string").map(({r,t,mid}) => valid(mid) ? {r,t,mid} : {r,t})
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
const valid = id => typeof id === "string" && /^[a-f0-9-]{36}:[ua]$/i.test(id)
const retention = 7*86400000
function archive(root, owner) {
  const dir = owner && path.join(root,"conversations",owner)
  function file(id) {
    if (!dir || !/^\d{1,24}$/.test(String(id))) throw Error("会話の保存先を確認できません")
    return path.join(dir, String(id)+".json")
  }
  function load(id) {
    const f = file(id)
    if (!fs.existsSync(f)) return []
    const rows = parse(id,fs.readFileSync(f,"utf8"))
    if (rows.some(m=>!valid(m.mid))) save(id,rows)
    return rows
  }
  function parse(id,text) {
    const data = JSON.parse(text)
    if (data.id !== id || !Array.isArray(data.messages) ||
        !data.messages.every(m => (m?.r==="a" || m?.r==="u") && typeof m.t==="string")) throw Error("会話ファイルが破損しています")
    return data.messages
  }
  function save(id,messages) {
    for (const m of messages) if (!valid(m.mid)) {
      m.mid = randomUUID()+":"+m.r
      m.legacy = true
    }
    write(file(id),{version:2,id,messages})
    return messages
  }
  function write(f,data) {
    const tmp = f+"."+randomUUID()
    fs.mkdirSync(dir,{recursive:true,mode:0o700})
    try {
      fs.writeFileSync(tmp,JSON.stringify(data),{mode:0o600,flag:"wx",flush:true})
      fs.renameSync(tmp,f)
    } finally { fs.rmSync(tmp,{force:true}) }
  }
  function index(chats) {
    if (!dir) throw Error("保存先を確認できません")
    const f=path.join(dir,"index.json")
    if (chats) write(f,chats.map(({id,name,mode})=>({id,name,mode})))
    if (chats) return chats
    if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f,"utf8"))
    if (!fs.existsSync(dir)) return []
    // Offline upgrade from older releases, before the first online list sync.
    return fs.readdirSync(dir).filter(n=>/^\d{1,24}\.json$/.test(n)).map(name=>{
      const id=name.slice(0,-5)
      return {id,name:"保存済みの会話 "+id,mode:"normal"}
    })
  }
  function bin(id) { return file(id)+".trash" }
  function trash() {
    if (!dir || !fs.existsSync(dir)) return []
    const result=[]
    for (const name of fs.readdirSync(dir)) {
      if (!/^\d{1,24}\.json\.trash$/.test(name)) continue
      const id=name.split(".")[0], f=bin(id)
      const expires=fs.statSync(f).mtimeMs+retention
      if (expires<=Date.now()) { fs.rmSync(f,{force:true}); continue }
      try {
        const {chat}=JSON.parse(fs.readFileSync(f,"utf8"))
        result.push({id,name:chat.name,mode:chat.mode,expires})
      } catch { result.push({id,name:"読み取り不可",expires}) }
    }
    return result.sort((a,b)=>b.expires-a.expires)
  }
  function restore(id,target=id) {
    if (!trash().some(c=>c.id===id)) return false
    const f=bin(id), value=JSON.parse(fs.readFileSync(f,"utf8"))
    if (value.chat.id!==id || !Array.isArray(value.messages)) throw Error("復元できません")
    if (load(target).length) throw Error("復元先に会話が存在します")
    save(target,value.messages)
    fs.rmSync(f)
    return true
  }
  return {
    file,load,index,trash,restore,
    recycle(id) {
      const chat=index().find(c=>c.id===id) || {id,name:"チャット",mode:"normal"}
      write(bin(id),{chat,messages:load(id)})
      fs.rmSync(file(id),{force:true})
    },
    purge(id) { fs.rmSync(bin(id),{force:true}) },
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
          if (rows.some(m=>!valid(m.mid))) chat.localRows = load(chat.id)
          else chat.localRows = rows
          remaining -= info.size
        } catch { /* Missing or unreadable: use the regular history request. */ }
      }
    },
    sync(id,remote) {
      const rows = load(id), merged = merge(rows,remote)
      return merged === rows && fs.existsSync(file(id)) ? rows : save(id,merged)
    },
    append(id,model,question,answer,turn=randomUUID()) {
      if (typeof question !== "string" || !answer || typeof answer !== "string") throw Error("会話を確認できません")
      const at = new Date().toISOString()
      const rows=load(id)
      if (rows.some(m=>m.mid===turn+":a")) return
      save(id,rows.concat([{r:"u",t:question,at,mid:turn+":u"},{r:"a",t:answer,model,at,mid:turn+":a"}]))
    },
    remove(id) { fs.rmSync(file(id),{force:true}) }
  }
}
// Remove expired files even when another dashboard account is in use.
// No file contents are read during the periodic sweep.
async function expireTrash(root) {
  const base=path.join(root,"conversations")
  for (const entry of await fs.promises.readdir(base,{withFileTypes:true})) {
    if (!entry.isDirectory() || !/^[a-f0-9]{64}$/.test(entry.name)) continue
    const dir=path.join(base,entry.name)
    for (const name of await fs.promises.readdir(dir)) {
      if (!/^\d{1,24}\.json\.trash$/.test(name)) continue
      const f=path.join(dir,name)
      try {
        const stat=await fs.promises.lstat(f)
        if (stat.isFile() && stat.mtimeMs+retention<=Date.now()) {
          if (fs.statSync(f).mtimeMs===stat.mtimeMs) fs.rmSync(f)
        }
      } catch {}
    }
  }
}
module.exports = { account, archive, merge, expireTrash }
