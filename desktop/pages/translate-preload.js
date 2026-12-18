const {contextBridge,ipcRenderer}=require("electron")
contextBridge.exposeInMainWorld("sarashina",{
  status:()=>ipcRenderer.invoke("translation-private","status"),
  save:key=>ipcRenderer.invoke("translation-private","save",key),
  remove:()=>ipcRenderer.invoke("translation-private","remove"),
  translate:payload=>ipcRenderer.invoke("translation-private","translate",payload)
})
