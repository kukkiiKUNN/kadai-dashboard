const test=require("node:test")
const assert=require("node:assert/strict")
const {translator}=require("../translate")
const input={source:"en",text:"Hello.",style:"polite"}
const dummy="example-test-only"
test("credential lifecycle and both translation directions",async()=>{
  let key
  const bodies=[]
  const run=translator(async(op,value)=>{
    if(op==="save")key=value
    if(op==="remove")key=null
    return key
  },async(url,opts)=>{
    assert.equal(url,"https://api.sarashina.ai/v1/translate")
    assert.equal(opts.redirect,"error")
    assert.equal(opts.headers.Authorization,"Bearer "+dummy)
    bodies.push(JSON.parse(opts.body))
    return {ok:true,json:async()=>({translated_text:"こんにちは"})}
  })
  assert.ok((await run("translate",input)).error)
  assert.ok((await run("save","invalid key")).error)
  assert.deepEqual(await run("save",dummy),{registered:true})
  assert.deepEqual(await run("status"),{registered:true})
  assert.deepEqual(await run("translate",{...input,extra:"ignored"}),{text:"こんにちは"})
  await run("translate",{...input,text:"こんにちは",source:"ja"})
  assert.deepEqual(bodies,[{text:"Hello.",source_lang:"en",target_lang:"ja",style:"polite"},{text:"こんにちは",source_lang:"ja",target_lang:"en"}])
  assert.deepEqual(await run("remove"),{registered:false})
  assert.ok((await run("translate",input)).error)
})
test("validate before key access and prevent overlapping calls",async()=>{
  let reads=0
  const run=translator(async()=>{reads++;return dummy},async()=>({ok:true,json:async()=>({translated_text:"ok"})}))
  for(const v of [{style:"bad"},{source:"fr"},{text:" "},{text:"😀".repeat(5001)}])
    assert.ok((await run("translate",{...input,...v})).error)
  assert.equal(reads,0)
  const first=run("translate",{...input,text:"😀".repeat(5000)})
  assert.ok((await run("remove")).error)
  assert.equal((await first).text,"ok")
})
test("no raw provider or storage errors in UI",async()=>{
  for(const status of [401,403,429,500,200,0]){
    const run=translator(async()=>dummy,async()=>{
      if(!status)throw Error(dummy)
      return {ok:status===200,status,json:async()=>({translated_text:dummy})}
    })
    const result=await run("translate",input)
    assert.ok(result.error && !JSON.stringify(result).includes(dummy))
  }
  assert.ok(!(await translator(async()=>{throw Error(dummy)})("status")).error.includes(dummy))
})
