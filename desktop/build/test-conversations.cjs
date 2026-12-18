const test=require("node:test"), assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path")
const {archive,account}=require("../conversations")
test("account isolation, restart, model switches and truncated server window",t=>{
 const root=fs.mkdtempSync(path.join(require("node:os").tmpdir(),"kadai-test-"))
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
 const id="123", a=archive(root,"first"), b=archive(root,"second")
 assert.equal(account(""),null)
 assert.throws(()=>a.file("../12"))
 const pair=[{r:"u",t:"first"},{r:"a",t:"reply"}]
 a.sync(id,pair)
 for(let i=0;i<20;i++) a.append(id,["Claude Code","Codex","Gemini"][i%3],"question"+i,"あ".repeat(6000)+i)
 const rows=archive(root,"first").load(id)
 assert.equal(rows.length,42)
 assert.equal(rows.at(-1).model,"Codex")
 assert.equal(rows.at(-1).t.length,6002)
 assert.deepEqual(b.load(id),[])
 assert.equal(a.sync(id,pair).length,42)
 const remote=rows.slice(-8).map(({r,t})=>({r,t:t.slice(0,1200)}))
 assert.equal(a.sync(id,remote).length,42)
 assert.equal(a.sync(id,remote.concat(pair)).length,44)
 a.remove(id)
 assert.deepEqual(a.load(id),[])
})

test("prime uses authorized IDs only, including empty histories, and ignores broken files",async t=>{
  const root=fs.mkdtempSync(path.join(require("node:os").tmpdir(),"kadai-warm-"))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  const store=archive(root,"demo")
  store.sync("1",[])
  store.append("2","Gemini","Q","A")
  store.append("3","Codex","hidden","private")
  fs.writeFileSync(store.file("4"),'{"id":"4","messages":[null]}')
  const chats=["1","2","4","5","../3"].map(id=>({id}))
  await store.prime(chats)
  assert.deepEqual(chats[0].localRows,[])
  assert.equal(chats[1].localRows[1].model,"Gemini")
  assert.ok(!JSON.stringify(chats).includes("private"))
  assert.ok(chats.slice(2).every(c=>!c.localRows))
})

test("a late history read cannot recreate a deleted file",async t=>{
  const root=fs.mkdtempSync(path.join(require("node:os").tmpdir(),"kadai-late-"))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  const source=fs.readFileSync(require.resolve("../main"),"utf8")
  const html='let CONFIG = {"userCode":"test","userEmail":"x@example.invalid"};'
  const store=archive(root,account(html))
  store.append("1","Gemini","Q","A")
  const api={}, e={senderFrame:{url:"kadai://app/"}}
  let reply
  const scope={fs,archive,account,boot:{html},app:{getPath:()=>root},fromApp:()=>true,
    ipcMain:{handle:(name,handler)=>api[name]=handler},
    server:{call:async fn=>fn==="aiGetChat"?new Promise(resolve=>{reply=resolve}):{ok:true,v:{ok:true}}}}
  require("node:vm").runInNewContext(source.slice(source.indexOf("const historyReads ="),source.indexOf('ipcMain.handle("info"')),scope)
  const pending=api.rpc(e,"aiGetChat",["1"])
  await api.rpc(e,"aiDelChat",["1"])
  reply({ok:true,v:{ok:true,msgs:[{r:"a",t:"late"}]}})
  assert.equal((await pending).ok,false)
  assert.equal(fs.existsSync(store.file("1")),false)
})

test("switches keep the same nodes and one request per chat; late sync cannot erase a reply",async()=>{
  const {installChatCache}=require("../chat-cache")
  function container(){
    return {
      children:[],scrollTop:0,scrollHeight:300,clientHeight:100,
      get firstChild(){ return this.children[0] },
      append(node){
        if(node.parent) node.parent.children.splice(node.parent.children.indexOf(node),1)
        node.parent=this
        this.children.push(node)
      },
      replaceChildren(fragment){ this.children=[]; while(fragment?.firstChild)this.append(fragment.firstChild) }
    }
  }
  const box=container(), calls=[], response={}, AI={chats:["1","2"].map(id=>({id,localRows:[{r:"a",t:id}]}))}
  const scope={AI,aiScroll(){},aiBubble(r,t){box.append({r,t})},
    document:{getElementById:()=>box,createDocumentFragment:container},
    kadaiApp:{call:(_, [id])=>new Promise(resolve=>{calls.push(id);response[id]=resolve})}}
  scope.window=scope
  require("node:vm").runInNewContext("("+installChatCache.toString()+")()",scope)
  const cache=scope.kdChats, open=id=>{AI.cur=id;cache.open(id)}
  cache.prune()
  open("1")
  const node=box.firstChild
  box.scrollTop=50
  for(let i=0;i<10;i++){open("2");open("1")}
  assert.equal(box.firstChild,node)
  assert.equal(box.scrollTop,50)
  const finish=cache.start("1","Gemini","Q")
  open("2")
  finish("answer")
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(calls,["1","2"])
  for(const id of calls) response[id]({ok:true,v:{ok:true,msgs:[]}})
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(box.firstChild.t,"2")
  open("1");open("2");open("1")
  assert.deepEqual(box.children.map(n=>n.t),["1","answer"])
})

test("rolling server window across local-only turns stays idempotent and preserves repeats",()=>{
  const {merge}=require("../conversations")
  const turn=i=>[{r:"u",t:"Q"+i},{r:"a",t:"A"+i}]
  const common=Array.from({length:8},(_,i)=>turn(i)).flat()
  const local=common.concat(turn(8))
  const remote=common.slice(2).concat(turn(9))
  const result=merge(local,remote)
  assert.deepEqual(result,local.concat(turn(9)))
  assert.equal(merge(result,remote),result)
  const repeat=remote.slice(2).concat(turn(9))
  assert.deepEqual(merge(result,repeat),result.concat(turn(9)))
  const another=[turn(9)[0],{r:"a",t:"別解"}]
  assert.deepEqual(merge(result,remote.concat(another)),result.concat(another))
})
