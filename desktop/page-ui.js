// Shared additions to the cached desktop document and to the Web template.
const fs = require("node:fs")
const path = require("node:path")
const read = name => fs.readFileSync(path.join(__dirname, name), "utf8")
const marker = 'id="kd-study-view"'
const {installChatCache,patchChatCache} = require("./chat-cache")
function bundle(cache = false) {
  const css = ["assistant-view.css", "chat-activity.css", "settings-view.css"].map(read).join("\n")
  const script = (cache ? ";("+installChatCache.toString()+")();\n" : "") + ["kd-icons.js", "assistant-view.js", "chat-activity.js", "settings-view.js"].map(read).join("\n;\n")
  return '<style ' + marker + '>' + css + '</style>\n<script>' + script.replace(/<\/script/gi, "<\\/script") + '</script>\n'
}
function decorate(html) {
  if (html.includes(marker) || !html.includes('id="ai-wrap"')) return html
  const safe = require("./ai-safety").applySafety(html)
    .replace("診断情報の添付は「設定 → 詳細設定 → アカウント・サポート", "診断情報の添付は「設定 → ヘルプとサポート")
  const patched = patchChatCache(safe)
  const addon = bundle(patched !== safe)
  const end = patched.lastIndexOf("</body>")
  return end < 0 ? patched + addon : patched.slice(0, end) + addon + patched.slice(end)
}
module.exports = { decorate, bundle }
