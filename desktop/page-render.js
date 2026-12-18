const fs = require("node:fs")
const path = require("node:path")
const { Worker, workerData, parentPort } = require("node:worker_threads")

function pageHtml(packed) {
  // アプリ用の小さな追加：スクロールバーを暗い色に（Windowsで灰色の太いバーにならないように）
  const style = "<style>::-webkit-scrollbar{width:10px;height:10px}::-webkit-scrollbar-track{background:transparent}" +
    "::-webkit-scrollbar-thumb{background:#ffffff26;border-radius:10px;border:2px solid transparent;background-clip:content-box}" +
    "::-webkit-scrollbar-thumb:hover{background-color:#ffffff40}::-webkit-scrollbar-corner{background:transparent}</style>"
  const shim = style + "<script>" + ["shim.js", "pc-page.js"].map(name => fs.readFileSync(path.join(__dirname, name), "utf8")).join("\n;\n") + "</script>"
  const page = packed ? require("node:zlib").inflateRawSync(packed).toString() : "<!DOCTYPE html><html><head></head><body></body></html>"
  const adapted = require("./compat").adapt(page, fs.readFileSync(path.join(__dirname, "live-panels.js"), "utf8"))
  const html = require("./page-ui").decorate(adapted)
  const head = html.match(/<head[^>]*>/i)
  if (!head) return shim + html
  const at = head.index + head[0].length
  return html.slice(0, at) + shim + html.slice(at)
}

// Transient template strings and parser state belong to a short-lived heap.
// Transfer only the completed UTF-8 page. Keep the synchronous path for
// environments that cannot start a worker from the application archive.
function renderPage(packed) {
  return new Promise((resolve,reject)=>{
    const worker = new Worker(__filename,{workerData:packed})
    worker.once("message",resolve)
    worker.once("error",reject)
    worker.once("exit",()=>reject(Error("画面の準備が中断されました")))
  }).catch(error=>{
    console.warn("page worker fallback",error.code || error.name)
    return pageHtml(packed)
  })
}
if (parentPort && workerData instanceof Uint8Array) {
  const result = new TextEncoder().encode(pageHtml(workerData))
  parentPort.postMessage(result,[result.buffer])
}
module.exports = { renderPage, pageHtml }
