const { app } = require("electron")
console.log("[mini] start")
app.whenReady().then(() => { console.log("[mini] READY"); setTimeout(() => app.quit(), 3000) })
