// Compatibility with the v1.6.2 HTML already cached on users’ PCs.
// Newer dashboards provide their own live panels. Never modify an unknown layout.
function adapt(html, panels) {
  if (html.includes("function bindPermissionPanels(")) return html
  const changes = [
    [
      'el.querySelector("#gmail-link-toggle")',
      '(el.querySelector("#gmail-link-toggle") || el.parentNode.matches("#auth-fold,#pc-fold,[data-pc-live]"))',
    ],
    [
      "if (keep) dlg.scrollTop = keep;",
      'if (keep) dlg.scrollTop = keep;\n    if (first && setKey === "advanced") document.dispatchEvent(new Event("kadai-advanced-open"));',
    ],
    ["  if (PC) setTimeout(makePcPanel, 1600)", ""],
    [
      "  setTimeout(makePanel, 1500)",
      "  const {init,loadAuth,loadPc}=bindPermissionPanels({PC,openAuth,makePanel,makePcPanel,toast,askOK})\n  init()",
    ],
    [
      "if (fold && fold.open) loadAuth()",
      'if (fold && (fold.open || document.getElementById("auth-head")?.closest("dialog[open]"))) loadAuth(true)',
    ],
    ['元の場所に残ってるよ"); loadPc()', '元の場所に残ってるよ"); loadPc(true)'],
    [
      "オンにすると、「AIの制作物」の中の作業フォルダにだけファイルを作れるよ（ほかの場所はさわれない）",
      "オンにすると「AIの制作物」に専用の作業フォルダを用意します。",
    ],
  ]
  const ranges = [
    ["  function size(n)", '  const dlg = document.getElementById("at-write")'],
    ["  let authUrl = null", "  const recheck = () => {"],
  ]
  const unique = (key) => html.includes(key) && html.indexOf(key) === html.lastIndexOf(key)
  if (
    !changes.every(([key]) => unique(key)) ||
    !ranges.every(
      ([start, end]) =>
        unique(start) &&
        unique(end) &&
        html.indexOf(end) > html.indexOf(start) &&
        html.indexOf(end) - html.indexOf(start) < 6000,
    )
  )
    return html
  for (const [start, end] of ranges) html = html.slice(0, html.indexOf(start)) + html.slice(html.indexOf(end))
  for (const [key, value] of changes) html = html.replace(key, () => value)
  return html.replace("  const {init,loadAuth,loadPc}", (key) => panels + "\n" + key)
}
module.exports = { adapt }
