// アプリができたあと、DMG・インストーラーにまとめる前に動く
//  1) Spotify を鳴らすための署名（castLabs EVS の VMP 署名）… GitHub の Secrets にアカウントがあるときだけ
//  2) Mac：アドホック署名（Appleの開発者登録なしで、Apple Silicon でも普通に起動できるように）
const { execFileSync } = require("child_process")
const path = require("path")

exports.default = async function (context) {
  const outDir = context.appOutDir
  const platform = context.electronPlatformName

  if (process.env.EVS_ACCOUNT_NAME && platform !== "linux") {
    console.log("VMP署名をします: " + outDir)
    execFileSync("python", ["-m", "castlabs_evs.vmp", "sign-pkg", outDir], { stdio: "inherit" })
  } else {
    console.log("VMP署名はスキップ（EVSのアカウントが設定されていません）")
  }

  if (platform === "darwin" && process.env.KADAI_SIGN !== "none") {
    const app = path.join(outDir, context.packager.appInfo.productFilename + ".app")
    console.log("アドホック署名をします: " + app)
    execFileSync("codesign", ["--force", "--deep", "--sign", "-", app], { stdio: "inherit" })
  }
}
