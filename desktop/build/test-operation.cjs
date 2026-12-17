const { test } = require("node:test")
const assert = require("node:assert/strict")
const { pointFrom, screenPoint, activityEvents, unobstructed } = require("../operation-events")

test("only single, literal pointer actions produce markers", () => {
  assert.deepEqual(pointFrom("await calc.click([68, 422]);"), { action: "click", x: 68, y: 422 })
  assert.deepEqual(pointFrom("await a.drag([10,5],[150,20])"), { action: "drag", x: 150, y: 20 })
  assert.equal(pointFrom('await a.scroll([32,64],"down",1)').x, 32)
  for (const code of [
    "await calc.click(10)",
    "app.click([1,2])",
    "await a.click([x,y])",
    "await a.click([-1,1])",
    "await a.click([1,2]);await a.click([2,3])",
    "await a.drag([1,2])",
    null,
  ])
    assert.equal(pointFrom(code), null)
})
test("Retina, moving the window, changed size and covered regions", () => {
  const frame = { number: 22, x: 276, y: 450, width: 230, height: 408, masks: [328, 591, 126, 126] }
  const shot = { ...frame, pixelsX: 460, pixelsY: 816 }
  const p = { x: 68, y: 422 }
  assert.deepEqual(screenPoint(p, shot, frame), { x: 310, y: 661 })
  assert.deepEqual(screenPoint(p, shot, { ...frame, x: -100 }), { x: -66, y: 661 })
  for (const patch of [{ number: 23 }, { width: 111 }, { pixelsY: 408 }, { pixelsX: 0 }])
    assert.equal(screenPoint(p, { ...shot, ...patch }, frame), null)
  assert.equal(screenPoint({ ...p, y: 816 }, shot, frame), null)
  assert.equal(screenPoint(p, null, frame), null)
  assert(unobstructed(frame, 310, 661, 1, 1))
  assert(!unobstructed(frame, 330, 661, 1, 1))
  assert(unobstructed(frame, 359, 455, 94, 25))
})
test("only authorized actions match a CUA call, and only a successful view can provide a preview", () => {
  const list = []
  const events = activityEvents((e) => list.push(e))
  const app = { id: "com.example.calc", name: "計算機" }
  const item = {
    type: "mcpToolCall",
    id: "i",
    server: "cua_repl",
    tool: "js",
    arguments: { code: "await a.click([12,42])" },
  }
  const end = {
    ...item,
    status: "completed",
    result: { content: [{ type: "image", mimeType: "image/png", data: "img" }] },
  }
  events.item("item/started", item)
  events.access("pending", app, "click")
  events.access("denied", app, "click")
  events.item("item/completed", end)
  assert.equal(list.length, 2)
  assert(!list.some((e) => e.point || e.image))
  events.item("item/started", item)
  events.access("allowed", app, "click")
  assert.equal(list.at(-1).point.y, 42)
  events.item("item/completed", end)
  assert(!list.at(-1).image)
  for (const status of ["failed", "completed"]) {
    events.item("item/started", { ...item, arguments: { code: "await a.getScreenshot()" } })
    events.access("full", app, "get_app_state")
    assert(!list.at(-1).point)
    events.item("item/completed", { ...end, status })
    assert.equal(list.at(-1).image, status === "completed" ? "img" : null)
  }
})
