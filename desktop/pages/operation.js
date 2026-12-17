const byId = (id) => document.getElementById(id)
const kind = new URLSearchParams(location.search).get("kind")
document.body.className = kind
let image = "",
  show = false,
  since = Date.now()
function drawPreview() {
  const visible = !!image && show
  byId("peek").hidden = !image
  byId("peek").setAttribute("aria-pressed", String(visible))
  byId("peek").textContent = visible ? "画像を隠す" : "プレビュー"
  byId("preview").hidden = !visible
  window.operation.expand(visible)
  if (visible) byId("preview").src = image
  else byId("preview").removeAttribute("src")
}
if (kind === "mini") {
  byId("stop").onclick = () => window.operation.stop()
  byId("peek").onclick = () => {
    show = !show
    drawPreview()
  }
  setInterval(() => {
    const elapsed = Math.max(0, Math.floor((Date.now() - since) / 1000))
    byId("clock").textContent = Math.floor(elapsed / 60) + ":" + String(elapsed % 60).padStart(2, "0")
  }, 500)
}
window.operation.onFrame((data) => {
  if (kind === "pointer") {
    for (const a of byId("pointer").getAnimations({ subtree: true })) {
      a.cancel()
      a.play()
    }
    return
  }
  if (kind !== "mini") return
  if (!data.thumbnail || byId("name").textContent !== data.name) show = false
  since = data.since
  document.body.dataset.state = data.state
  byId("name").textContent = data.name
  byId("detail").textContent = data.detail
  byId("state").textContent = data.label
  image = data.thumbnail || ""
  drawPreview()
})
