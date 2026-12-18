// アプリができたあと、DMG・インストーラーにまとめる前に動く
//  1) Spotify を鳴らすための署名（castLabs EVS の VMP 署名）… GitHub の Secrets にアカウントがあるときだけ
//  2) Mac：アドホック署名（Appleの開発者登録なしで、Apple Silicon でも普通に起動できるように）
const { execFileSync } = require("child_process")
const path = require("path")
const fs = require("fs")

exports.default = async function (context) {
  const outDir = context.appOutDir
  const platform = context.electronPlatformName

  // Web版の出力が欠けたままオフライン版を配布しない。
  const resources = platform === "darwin"
    ? path.join(outDir, context.packager.appInfo.productFilename + ".app", "Contents", "Resources")
    : path.join(outDir, "resources")
  const campus = require("../package.json").build.extraResources.find(item => item.to === "campus")
  for (const name of campus.filter) {
    const file = path.join(resources, campus.to, name)
    if (!fs.existsSync(file) || !fs.statSync(file).size) throw new Error("マップの同梱ファイルが不足しています " + name)
  }

  if (platform === "darwin") {
    const secretTool = path.join(resources,"kadai-translate-key")
    execFileSync("xcrun",["clang","-fobjc-arc","-O2","-mmacosx-version-min=12.0",
      "-arch","arm64","-arch","x86_64","-framework","Foundation","-framework","Security",
      path.join(__dirname,"translate-key.m"),"-o",secretTool],{stdio:"inherit"})
    execFileSync("codesign",["--force","--sign","-",secretTool],{stdio:"inherit"})
    const binary = path.join(resources,"kadai-window-frame")
    execFileSync("xcrun",["clang","-fobjc-arc","-O2","-mmacosx-version-min=12.0",
      "-arch","arm64","-arch","x86_64","-framework","AppKit","-framework","CoreGraphics",
      path.join(__dirname,"window-frame.m"),"-o",binary],{stdio:"inherit"})
    execFileSync("codesign",["--force","--sign","-",binary],{stdio:"inherit"})
  }

  if (process.env.EVS_ACCOUNT_NAME && platform !== "linux") {
    console.log("VMP署名をします: " + outDir)
    execFileSync("python", ["-m", "castlabs_evs.vmp", "sign-pkg", outDir], { stdio: "inherit" })
  } else {
    console.log("VMP署名はスキップ（EVSのアカウントが設定されていません）")
  }

  if (platform === "darwin") {
    // アプリの中の名前は英字（日本語だとMacで起動直後に落ちる）。Finderなどに出る名前だけ日本語にする
    const names = ["CFBundleDisplayName", "CFBundleName"]
    const text = names.map((key) => '"' + key + '" = "課題ダッシュボード";').join("\n") + "\n"
    for (const lang of ["ja", "en"]) {
      const dir = path.join(outDir, context.packager.appInfo.productFilename + ".app", "Contents", "Resources", lang + ".lproj")
      fs.mkdirSync(dir, { recursive: true })
      fs.writeFileSync(path.join(dir, "InfoPlist.strings"), text)
    }
  }

  if (platform === "darwin" && process.env.KADAI_SIGN !== "none") {
    const app = path.join(outDir, context.packager.appInfo.productFilename + ".app")
    console.log("アドホック署名をします: " + app)
    execFileSync("codesign", ["--force", "--deep", "--sign", "-", app], { stdio: "inherit" })
  }
}
