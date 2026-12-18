const test = require("node:test")
const assert = require("node:assert/strict")
const {claudeLine} = require("../cli")
test("Claude reports public text and tool labels only; keeps final answer separate",()=>{
  const rows = []
  const feed = event => claudeLine(JSON.stringify(event),text=>rows.push(text))
  feed({type:"assistant",message:{content:[
    {type:"thinking",thinking:"private"},{type:"text",text:"比較しています"},
    {type:"tool_use",name:"Read",input:{path:"private"}}
  ]}})
  assert.deepEqual(rows,["比較しています","資料を読み取り中"])
  assert.deepEqual(feed({type:"result",result:"answer"}),{out:"answer"})
  assert.ok(feed({type:"result",is_error:true,result:"failure"}).msg)
})

test("refresh on launch and in background only notifies; account change still replaces the view",async()=>{
  const source = require("node:fs").readFileSync(require.resolve("../main"),"utf8")
  const state = {compactBoot:b=>({...b,hash:b.html}),showing:"app",boot:{kind:"app",user:"a",html:"1"},step(){},writeData(){},
    server:{boot:async()=>next},uiHash:x=>x,toBar:(k,v)=>events.push([k,v]),showApp:()=>loads++}
  let loads = 0, next = {...state.boot,html:"2"}
  const events = []
  require("node:vm").runInNewContext(source.slice(source.indexOf("let booting ="),source.indexOf("function openLogin(")),state)
  await state.refreshBoot()
  next = {...next,html:"3"}
  await state.refreshBoot()
  assert.equal(loads,0)
  assert.equal(events.filter(([k,v])=>k==="newui" && v).length,2)
  next = {...next,user:"b"}
  await state.refreshBoot()
  assert.equal(loads,1)
})

test("render the same offline page from a compressed template in an isolated worker",async()=>{
  const {renderPage,pageHtml}=require("../page-render")
  const packed=require("node:zlib").deflateRawSync('<html><head></head><body><div id="ai-wrap">テスト</div></body></html>')
  const result=await renderPage(packed)
  assert.ok(result instanceof Uint8Array)
  assert.equal(Buffer.from(result).toString("utf8"),pageHtml(packed))
})
