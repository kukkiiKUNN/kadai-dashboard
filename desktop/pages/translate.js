const by=id=>document.getElementById(id)
const api=window.sarashina, source=by("source"), target=by("target"), settings=by("settings")
let registered=false, busy=false, lang="en"
function message(text,error=false){
  by("status").textContent=text
  by("status").classList.toggle("warn",error)
}
function update(){
  const n=Array.from(source.value).length
  by("length").textContent=n.toLocaleString("ja-JP")+" / 5,000"
  by("length").classList.toggle("warn",n>5000)
  by("send").disabled=busy || n>5000 || !source.value.trim()
  by("copy").disabled=busy || !target.value
  by("clear").disabled=busy || !n
  by("swap").disabled=by("style").disabled=by("key").disabled=busy
  source.readOnly=busy
  by("count").textContent=target.value?Array.from(target.value).length.toLocaleString("ja-JP")+"文字":""
  by("from").textContent=lang==="en"?"英語":"日本語"
  by("to").textContent=lang==="en"?"日本語":"英語"
  by("style").hidden=lang!=="en"
  by("state").textContent=registered?"登録済み · 保存すると置き換わります":"未登録"
  by("remove").hidden=!registered
}
function reset(){target.value="";message("");update()}
source.oninput=reset
by("style").onchange=reset
by("clear").onclick=()=>{source.value="";reset();source.focus()}
by("swap").onclick=()=>{
  lang=lang==="en"?"ja":"en"
  if(target.value) [source.value,target.value]=[target.value,source.value]
  message("");update()
}
by("key").onclick=()=>{by("feedback").textContent="";settings.showModal();by("secret").focus()}
by("cancel").onclick=()=>settings.close()
settings.onclose=()=>{by("secret").value=""}
async function configure(remove){
  if (busy) return
  if (remove && !confirm("このPCの登録を削除しますか？ 発行済みのキーは失効しません。")) return
  if (!remove && registered && !confirm("このPCの登録を置き換えますか？")) return
  busy=true;update()
  try {
    const r=await (remove?api.remove():api.save(by("secret").value))
    if(r.error){by("feedback").textContent=r.error;return}
    registered=r.registered
    settings.close()
    message(remove?"登録を削除しました":"キーを保存しました。翻訳すると接続を確認できます。")
  } catch {by("feedback").textContent="設定を変更できませんでした。"}
  finally{busy=false;update()}
}
by("save").onclick=()=>configure(false)
by("remove").onclick=()=>configure(true)
by("copy").onclick=async()=>{
  try {await navigator.clipboard.writeText(target.value);message("訳文をコピーしました")}
  catch {target.select();message("選択した訳文を手動でコピーしてください",true)}
}
by("send").onclick=async()=>{
  if(busy)return
  if(!registered)return by("key").click()
  busy=true;target.value="";update()
  const start=Date.now()
  function tick(){message("さらしなで翻訳中 · "+Math.floor((Date.now()-start)/1000)+"秒")}
  tick()
  const timer=setInterval(tick,1000)
  try {
    const r=await api.translate({text:source.value,source:lang,style:by("style").value})
    if(r.error)return message(r.error,true)
    target.value=r.text;message("翻訳が完了しました")
  } catch {message("翻訳できませんでした。原文を残しました。",true)}
  finally {clearInterval(timer);busy=false;update()}
}
source.onkeydown=e=>{if((e.metaKey||e.ctrlKey)&&e.key==="Enter"&&!e.isComposing)by("send").click()}
busy=true;update()
api.status().then(r=>{
  registered=!!r.registered
  if(r.error || !registered)message(r.error||"「APIキー設定」からキーを登録してください。",!!r.error)
}).catch(()=>message("キーの登録状態を確認できませんでした。",true)).finally(()=>{busy=false;update()})
