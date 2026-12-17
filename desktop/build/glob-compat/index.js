// asar 3 promisifies glob.glob. rimraf 2 expects a callable module with
// .sync and .hasMagic. Keep their callback API while using the current glob.
const modern = require("modern-glob")
function options(opts) {
  return { windowsPathsNoEscape: true, ...opts }
}
function glob(pattern, opts, callback) {
  if (typeof opts === "function") { callback = opts; opts = {} }
  const result = modern.glob(pattern, options(opts))
  if (!callback) return result
  result.then(files => callback(null, files), callback)
}
glob.glob = glob
glob.hasMagic = (pattern, opts) => modern.hasMagic(pattern, options(opts))
glob.sync = (pattern, opts) => modern.globSync(pattern, options(opts))
module.exports = glob
