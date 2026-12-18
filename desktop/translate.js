const fs=require("node:fs")
const path=require("node:path")
const {execFile}=require("node:child_process")
const endpoint="https://api.sarashina.ai/v1/translate"
const valid=key=>typeof key==="string" && /^[!-~]{1,4096}$/.test(key)

function credentialStore({app,safeStorage}) {
  const file=path.join(app.getPath("userData"),"translation.bin")
  return async (op,key)=>{
    if (process.platform==="darwin") {
      return new Promise((resolve,reject)=>{
        const child=execFile(path.join(process.resourcesPath,"kadai-translate-key"),[op],
          {timeout:90000,maxBuffer:8192},(err,out)=>{
            if (err?.code===2 && op!=="save") return resolve(false)
            if (err) return reject(Error("keychain"))
            resolve(op==="get"?out:true)
          })
        child.stdin.on("error",()=>{})
        child.stdin.end(op==="save"?key:undefined)
      })
    }
    if (process.platform!=="win32" || !safeStorage.isEncryptionAvailable()) throw Error("storage")
    if (op==="status") return fs.existsSync(file)
    if (op==="remove") return fs.rmSync(file,{force:true})
    if (op==="save") {
      const tmp=file+".tmp"
      fs.writeFileSync(tmp,safeStorage.encryptString(key),{mode:0o600})
      fs.renameSync(tmp,file)
      return
    }
    return fs.existsSync(file) && safeStorage.decryptString(fs.readFileSync(file))
  }
}

function translator(store,request=fetch) {
  let pending=false
  return async function run(op,data) {
    if (pending) return {error:"処理が終わってからお試しください。"}
    pending=true
    try {
      if (op==="status") return {registered:!!await store("status")}
      if (op==="remove") {await store("remove");return {registered:false}}
      if (op==="save") {
        const key=typeof data==="string"?data.trim():""
        if (!valid(key)) return {error:"APIキーだけを入力してください。"}
        await store("save",key)
        return {registered:true}
      }
      if(op!=="translate")return {error:"この操作は利用できません。"}
      const {text,source,style}=data||{}
      if (typeof text!=="string" || !text.trim() || text.length>10000 || Array.from(text).length>5000)
        return {error:"原文を1〜5,000文字で入力してください。"}
      if (!["ja","en"].includes(source) || !["plain","polite","auto"].includes(style))
        return {error:"翻訳方向と文体を確認してください。"}
      const key=await store("get")
      if (!valid(key)) return {error:"APIキーを登録してください。"}
      const payload={text,source_lang:source,target_lang:source==="ja"?"en":"ja"}
      if (source==="en") payload.style=style
      try {
        const r=await request(endpoint,{method:"POST",redirect:"error",signal:AbortSignal.timeout(45000),
          headers:{Authorization:"Bearer "+key,"Content-Type":"application/json"},body:JSON.stringify(payload)})
        if (!r.ok) return {error:[401,403].includes(r.status)?"認証に失敗しました。APIキーと利用権限を確認してください。":
          r.status===429?"利用制限に達しました。時間をおいてお試しください。":
          r.status===400?"原文と翻訳方向を確認してください。":"翻訳サービスに接続できませんでした。"}
        const result=(await r.json()).translated_text
        if (typeof result==="string" && result.trim() && !(key.length>=10 && result.includes(key))) return {text:result}
        return {error:"訳文を受け取れませんでした。"}
      } catch {return {error:"通信が途切れたか時間切れです。原文を残しました。"}}
    } catch {return {error:"キーの保管先にアクセスできません。OSの許可を確認してください。"}}
    finally {pending=false}
  }
}
module.exports={translator,credentialStore}
