// Only interpret a single, explicit pointer operation. Never execute tool code
// or infer coordinates from text, accessibility indices or the user's mouse.
const labels = new Map([
  ["get_app_state", "画面を確認しています"],
  ["click", "クリックしています"],
  ["drag", "ドラッグしています"],
  ["scroll", "スクロールしています"],
  ["press_key", "キーを入力しています"],
  ["type_text", "文字を入力しています"],
  ["type_characters", "文字を入力しています"],
  ["paste", "貼り付けています"],
  ["set_value", "入力内容を更新しています"],
  ["select_text", "文字を選択しています"],
  ["perform_secondary_action", "メニューを操作しています"],
])
function pointFrom(code) {
  if (typeof code !== "string" || code.length > 400) return null
  const m =
    /^\s*await\s+[\w$]+\.(click|scroll|drag)\(\s*\[\s*(\d{1,5})\s*,\s*(\d{1,5})\s*\]\s*(?:,\s*\[\s*(\d{1,5})\s*,\s*(\d{1,5})\s*\]\s*)?(?:,\s*(?:\{[\w\s'",.:_-]*\}|["']\w+["'])(?:\s*,\s*\d+)?)?\s*\)\s*;?\s*$/.exec(
      code,
    )
  if (!m || (m[1] === "drag") !== !!m[4]) return null
  return { action: m[1], x: Number(m[4] || m[2]), y: Number(m[5] || m[3]) }
}
function unobstructed({ masks }, x, y, width, height) {
  for (let i = 0; i < masks.length; i += 4) {
    const left = masks[i],
      top = masks[i + 1]
    if (left < x + width && left + masks[i + 2] > x && top < y + height && top + masks[i + 3] > y) return false
  }
  return true
}
function screenPoint(point, shot, frame) {
  if (
    !point ||
    !shot ||
    !frame ||
    frame.number !== shot.number ||
    frame.width !== shot.width ||
    frame.height !== shot.height
  )
    return null
  const sx = shot.pixelsX / frame.width,
    sy = shot.pixelsY / frame.height
  if (
    !Number.isFinite(sx + sy) ||
    sx <= 0 ||
    sy <= 0 ||
    Math.abs(sx / sy - 1) > 0.01 ||
    !Number.isFinite(point.x) ||
    !Number.isFinite(point.y) ||
    point.x < 0 ||
    point.y < 0 ||
    point.x >= shot.pixelsX ||
    point.y >= shot.pixelsY
  )
    return null
  return {
    x: frame.x + Math.min(frame.width - 1, Math.round(point.x / sx)),
    y: frame.y + Math.min(frame.height - 1, Math.round(point.y / sy)),
  }
}
function activityEvents(emit) {
  const calls = new Map()
  function report(event) {
    try {
      emit?.(event)
    } catch {
      /* display failures must not grant access or block an answer */
    }
  }
  return {
    item(method, item) {
      if (item?.type !== "mcpToolCall" || item.server !== "cua_repl" || item.tool !== "js" || !item.id) return
      if (method === "item/started") {
        const code = item.arguments?.code
        calls.set(item.id, {
          point: pointFrom(code),
          screenshot:
            typeof code === "string" &&
            /^\s*await\s+[\w$]+\.get(?:AXStateAnd)?Screenshot\(\s*\)\s*;?\s*$/.test(code),
        })
      } else if (method === "item/completed") {
        const call = calls.get(item.id)
        calls.delete(item.id)
        if (!call?.id) return
        const images =
          item.status === "completed" &&
          call.action === "get_app_state" &&
          call.screenshot &&
          Array.isArray(item.result?.content)
            ? item.result.content.filter((i) => i?.type === "image")
            : []
        const image =
          images.length === 1 &&
          typeof images[0].data === "string" &&
          ["image/png", "image/jpeg"].includes(images[0].mimeType) &&
          images[0].data.length < 12000000
            ? images[0].data
            : null
        report({ kind: "end", id: call.id, image, failed: item.status !== "completed" })
      }
    },
    access(state, app, action) {
      if (!labels.has(action)) return
      const allowed = state === "allowed" || state === "full"
      const call = calls.size === 1 ? [...calls.values()][0] : null
      if (call && call.id) {
        call.screenshot = false
        call.point = null
      }
      if (allowed && call) {
        call.id = app.id
        call.action = action
      }
      report({
        kind: state,
        action,
        id: app.id,
        name: app.name,
        detail: labels.get(action),
        point: allowed && call?.point?.action === action ? call.point : null,
      })
    },
  }
}
module.exports = { unobstructed, labels, pointFrom, screenPoint, activityEvents }
