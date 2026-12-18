;(()=>{
  function setup(){
    if(!window.kadaiApp?.openTranslation || typeof KIT_TOOLS==="undefined" || typeof window.kitOpen!=="function")return
    const id="kit-translate"
    if(KIT_TOOLS.some(t=>t.id===id))return
    KIT_TOOLS.unshift({id,tab:"text",ic:"🌐",name:"翻訳",d:"さらしな（ベータ版）で日英・英日翻訳",kw:"ほんやく 日本語 英語 和訳 英訳 sarashina translate 常体 敬体"})
    const open=window.kitOpen
    window.kitOpen=function(key){
      if(key===id)return window.kadaiApp.openTranslation()
      return open.apply(this,arguments)
    }
    if(document.querySelector("#kit-grid .kit-tile"))window.kitGrid()
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",setup,{once:true})
  else setup()
})()
