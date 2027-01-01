import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { root } from "./build.mjs";
import { cacheDir, run, sha256, tarTool } from "./toolchain.mjs";

const APP_NAME = "OmpBuddy";
const APP_ID = "com.ompbuddy.app";
const NSIS_BUNDLE_VERSION = "3.13";
const NSIS_BUNDLE_SHA256 = "c18e9ad9684cf4c5bbd7b768cbf1b056d40771d7bd9ae1b513346452decf89d2";
const NSIS_BUNDLE_URL =
  "https://github.com/electron-userland/electron-builder-binaries/releases/download/nsis%402.0.4/nsis-bundle-3.13.tar.gz";
const RCODESIGN_VERSION = "0.29.0";
const RCODESIGN_SHA256 = {
  "x86_64-unknown-linux-musl": "dbe85cedd8ee4217b64e9a0e4c2aef92ab8bcaaa41f20bde99781ff02e600002",
  "x86_64-pc-windows-msvc": "54bb500e2da7a8de02fcae0f331d1cac6e6d7173b4281042ff9c528ba3159aaa",
};
const DMG_COMMIT = "3d3581c3dfa304a59b0a91915229285805b43ff6";

/** Fetch the pinned NSIS bundle once and return { makensis, nsisDir } for the host OS. */
function ensureMakensis() {
  const dir = cacheDir(`ompbuddy-nsis-${NSIS_BUNDLE_VERSION}`);
  const bundle = path.join(dir, "nsis-bundle");
  // Include/ and Contrib/ live under windows/ for every platform's makensis binary.
  const nsisDir = path.join(bundle, "windows");
  const hostDir = process.platform === "win32" ? "windows"
    : process.platform === "darwin" ? `mac/${process.arch}`
      : `linux/${process.arch}`;
  const makensis = path.join(bundle, hostDir, process.platform === "win32" ? "makensis.exe" : "makensis");
  if (fs.existsSync(makensis)) {
    if (process.platform !== "win32") fs.chmodSync(makensis, 0o755);
    return { makensis, nsisDir };
  }

  const archive = path.join(dir, `nsis-bundle-${NSIS_BUNDLE_VERSION}.tar.gz`);
  fs.mkdirSync(dir, { recursive: true });
  if (!fs.existsSync(archive) || sha256(archive) !== NSIS_BUNDLE_SHA256) {
    console.log("fetching NSIS toolchain…");
    run("curl", ["-fL", "--retry", "3", "-o", archive, NSIS_BUNDLE_URL], "下载 NSIS 工具链");
    if (sha256(archive) !== NSIS_BUNDLE_SHA256) {
      fs.rmSync(archive, { force: true });
      throw new Error("NSIS 工具链 SHA-256 校验失败");
    }
  }
  const tar = tarTool();
  run(tar.command, [...tar.prefixArgs, "-xzf", archive, "-C", dir], "解压 NSIS 工具链");
  if (!fs.existsSync(makensis)) throw new Error(`解压后未找到 ${makensis}`);
  if (process.platform !== "win32") fs.chmodSync(makensis, 0o755);
  return { makensis, nsisDir };
}

/** Download pinned rcodesign (apple-codesign) for ad-hoc signing .app bundles off macOS. */
export function ensureRcodesign() {
  const isWin = process.platform === "win32";
  const target = isWin ? "x86_64-pc-windows-msvc" : "x86_64-unknown-linux-musl";
  const exeName = isWin ? "rcodesign.exe" : "rcodesign";
  const dir = cacheDir(`ompbuddy-rcodesign-${RCODESIGN_VERSION}`);
  const binary = path.join(dir, exeName);
  if (fs.existsSync(binary)) return binary;

  const ext = isWin ? "zip" : "tar.gz";
  const archive = path.join(dir, `apple-codesign-${RCODESIGN_VERSION}-${target}.${ext}`);
  const url = `https://github.com/indygreg/apple-platform-rs/releases/download/apple-codesign%2F${RCODESIGN_VERSION}/apple-codesign-${RCODESIGN_VERSION}-${target}.${ext}`;
  const expected = RCODESIGN_SHA256[target];
  fs.mkdirSync(dir, { recursive: true });
  console.log(`fetching rcodesign ${RCODESIGN_VERSION} (${target})…`);
  run("curl", ["-fL", "--retry", "3", "-o", archive, url], "下载 rcodesign");
  if (expected && sha256(archive) !== expected) {
    fs.rmSync(archive, { force: true });
    throw new Error("rcodesign SHA-256 校验失败");
  }
  if (isWin) {
    run("powershell", ["-NoProfile", "-Command", "Expand-Archive", "-LiteralPath", archive, "-DestinationPath", dir, "-Force"], "解压 rcodesign");
    const nested = path.join(dir, `apple-codesign-${RCODESIGN_VERSION}-${target}`, exeName);
    if (fs.existsSync(nested)) fs.copyFileSync(nested, binary);
  } else {
    const tar = tarTool();
    run(tar.command, [...tar.prefixArgs, "-xzf", archive, "-C", dir, "--strip-components=1"], "解压 rcodesign");
  }
  if (!fs.existsSync(binary)) throw new Error(`解压后未找到 ${binary}`);
  return binary;
}

/** Build the pure-Go mkdmg CLI from leaanthony/dmg so Linux/Windows can emit UDZO/HFS+ .dmg. */
function ensureMkdmg() {
  const dir = cacheDir(`ompbuddy-mkdmg-${DMG_COMMIT.slice(0, 8)}`);
  const binary = path.join(dir, process.platform === "win32" ? "mkdmg.exe" : "mkdmg");
  if (fs.existsSync(binary)) return binary;

  const go = spawnSync("go", ["version"], { stdio: "ignore" });
  if (go.status !== 0) throw new Error("跨平台生成 dmg 需要 Go 1.24+（请先安装 Go 或 setup-go）");
  fs.mkdirSync(dir, { recursive: true });
  console.log("building mkdmg from leaanthony/dmg…");
  run("go", ["install", `github.com/leaanthony/dmg/cmd/mkdmg@${DMG_COMMIT}`], "编译 mkdmg", { GOBIN: dir });
  if (!fs.existsSync(binary)) throw new Error(`编译后未找到 ${binary}`);
  return binary;
}

function nsisQuote(value) {
  return `"${String(value).replace(/"/g, '$\\"')}"`;
}

/** External releases (v* tags) minimize download size; other builds optimize for CI speed. */
function externalRelease() {
  return process.env.OB_EXTERNAL_RELEASE === "1";
}

function fourPartVersion(version) {
  const parts = String(version).split(".").map((part) => parseInt(part, 10) || 0);
  while (parts.length < 4) parts.push(0);
  return parts.slice(0, 4).join(".");
}

function buildNsisInstaller({ releaseDir, version, arch, iconIco, outFile }) {
  const { makensis, nsisDir } = ensureMakensis();
  const fileVersion = fourPartVersion(version);
  const uninstallKey = `Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${APP_NAME}`;
  const compression = externalRelease()
    ? ["SetCompressor /SOLID lzma", "SetCompressorDictSize 64"]
    : ["SetCompressor /SOLID zlib"];
  const script = [
    '!include "MUI2.nsh"',
    '!include "FileFunc.nsh"',
    "",
    `Name "${APP_NAME}"`,
    `OutFile ${nsisQuote(outFile)}`,
    `InstallDir "$LOCALAPPDATA\\Programs\\${APP_NAME}"`,
    `InstallDirRegKey HKCU "${uninstallKey}" "InstallLocation"`,
    "RequestExecutionLevel user",
    ...compression,
    `!define MUI_ICON ${nsisQuote(iconIco)}`,
    `!define MUI_UNICON ${nsisQuote(iconIco)}`,
    "",
    `VIProductVersion "${fileVersion}"`,
    `VIAddVersionKey ProductName "${APP_NAME}"`,
    'VIAddVersionKey FileDescription "OmpBuddy — open-source desktop coding agent built on omp"',
    `VIAddVersionKey FileVersion "${fileVersion}"`,
    `VIAddVersionKey ProductVersion "${fileVersion}"`,
    `VIAddVersionKey CompanyName "${APP_NAME}"`,
    "VIAddVersionKey LegalCopyright \"MIT License\"",
    "",
    "!insertmacro MUI_PAGE_WELCOME",
    "!insertmacro MUI_PAGE_DIRECTORY",
    "!insertmacro MUI_PAGE_INSTFILES",
    "!insertmacro MUI_PAGE_FINISH",
    "!insertmacro MUI_UNPAGE_CONFIRM",
    "!insertmacro MUI_UNPAGE_INSTFILES",
    '!insertmacro MUI_LANGUAGE "English"',
    '!insertmacro MUI_LANGUAGE "SimpChinese"',
    "",
    'Section "Install"',
    '  SetOutPath "$INSTDIR"',
    `  File /r ${nsisQuote(path.join(releaseDir, "*"))}`,
    `  WriteUninstaller "$INSTDIR\\Uninstall ${APP_NAME}.exe"`,
    `  CreateDirectory "$SMPROGRAMS\\${APP_NAME}"`,
    `  CreateShortcut "$SMPROGRAMS\\${APP_NAME}\\${APP_NAME}.lnk" "$INSTDIR\\${APP_NAME}.exe"`,
    `  CreateShortcut "$DESKTOP\\${APP_NAME}.lnk" "$INSTDIR\\${APP_NAME}.exe"`,
    `  WriteRegStr HKCU "${uninstallKey}" "DisplayName" "${APP_NAME}"`,
    `  WriteRegStr HKCU "${uninstallKey}" "DisplayVersion" "${version}"`,
    `  WriteRegStr HKCU "${uninstallKey}" "Publisher" "${APP_NAME}"`,
    `  WriteRegStr HKCU "${uninstallKey}" "DisplayIcon" "$INSTDIR\\${APP_NAME}.exe,0"`,
    `  WriteRegStr HKCU "${uninstallKey}" "UninstallString" '"$INSTDIR\\Uninstall ${APP_NAME}.exe"'`,
    `  WriteRegStr HKCU "${uninstallKey}" "InstallLocation" "$INSTDIR"`,
    `  \${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2`,
    `  WriteRegDWORD HKCU "${uninstallKey}" "EstimatedSize" $0`,
    `  WriteRegDWORD HKCU "${uninstallKey}" "NoModify" 1`,
    `  WriteRegDWORD HKCU "${uninstallKey}" "NoRepair" 1`,
    "SectionEnd",
    "",
    'Section "Uninstall"',
    `  Delete "$DESKTOP\\${APP_NAME}.lnk"`,
    `  Delete "$SMPROGRAMS\\${APP_NAME}\\${APP_NAME}.lnk"`,
    `  RMDir "$SMPROGRAMS\\${APP_NAME}"`,
    `  DeleteRegKey HKCU "${uninstallKey}"`,
    `  Delete "$INSTDIR\\Uninstall ${APP_NAME}.exe"`,
    '  RMDir /r "$INSTDIR"',
    "SectionEnd",
    "",
  ].join("\n");

  const scriptFile = path.join(os.tmpdir(), `ompbuddy-installer-${process.pid}.nsi`);
  // NSIS requires a UTF-8 BOM for non-ASCII characters in .nsi scripts.
  fs.writeFileSync(scriptFile, `\uFEFF${script}`, "utf8");
  try {
    console.log(`building NSIS installer for win32-${arch}…`);
    // POSIX makensis uses '-' for switches; Windows accepts '/'.
    const opt = process.platform === "win32" ? "/" : "-";
    run(makensis, [`${opt}NOCD`, `${opt}V2`, scriptFile], "生成 NSIS 安装包", { NSISDIR: nsisDir });
  } finally {
    fs.rmSync(scriptFile, { force: true });
  }
  return outFile;
}

function buildDebInstaller({ releaseDir, version, arch, iconPng, outFile }) {
  const dpkgDeb = spawnSync("dpkg-deb", ["--version"], { stdio: "ignore" }).status === 0
    ? "dpkg-deb"
    : null;
  if (!dpkgDeb) throw new Error("Linux 打包需要 dpkg-deb（请先安装 dpkg）");

  const debArch = arch === "arm64" ? "arm64" : "amd64";
  const staging = fs.mkdtempSync(path.join(os.tmpdir(), "ompbuddy-deb-"));
  const debRoot = path.join(staging, "ompbuddy");
  try {
    fs.mkdirSync(path.join(debRoot, "DEBIAN"), { recursive: true });
    fs.cpSync(releaseDir, path.join(debRoot, "opt", APP_NAME), { recursive: true, force: true });

    let installedSize = 0;
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.isFile()) installedSize += fs.statSync(full).size;
      }
    };
    walk(releaseDir);

    const control = [
      "Package: ompbuddy",
      `Version: ${version}`,
      `Architecture: ${debArch}`,
      "Maintainer: OmpBuddy <ompbuddy@users.noreply.github.com>",
      `Installed-Size: ${Math.ceil(installedSize / 1024)}`,
      "Depends: libgtk-3-0, libnss3, libasound2t64 | libasound2, libgbm1, libatk-bridge2.0-0, libxkbcommon0, libdrm2, libxcomposite1, libxdamage1, libxfixes3, libxrandr2, libpango-1.0-0, libcairo2, libatspi2.0-0",
      "Section: devel",
      "Priority: optional",
      "Homepage: https://ompbuddy.atoken.tech",
      "Description: OmpBuddy - open-source desktop coding agent built on omp",
      "",
    ].join("\n");
    fs.writeFileSync(path.join(debRoot, "DEBIAN", "control"), control, "utf8");

    const binDir = path.join(debRoot, "usr", "bin");
    const desktopDir = path.join(debRoot, "usr", "share", "applications");
    const iconDir = path.join(debRoot, "usr", "share", "icons", "hicolor", "512x512", "apps");
    for (const dir of [binDir, desktopDir, iconDir]) fs.mkdirSync(dir, { recursive: true });

    const launcher = path.join(binDir, "ompbuddy");
    fs.writeFileSync(launcher, `#!/bin/sh\nexec /opt/${APP_NAME}/${APP_NAME} "$@"\n`, "utf8");
    fs.chmodSync(launcher, 0o755);

    const desktop = [
      "[Desktop Entry]",
      `Name=${APP_NAME}`,
      "Comment=Open-source desktop coding agent built on omp",
      "Exec=/usr/bin/ompbuddy %U",
      "Icon=ompbuddy",
      "Terminal=false",
      "Type=Application",
      "Categories=Development;IDE;",
      `StartupWMClass=${APP_NAME}`,
      "",
    ].join("\n");
    fs.writeFileSync(path.join(desktopDir, "ompbuddy.desktop"), desktop, "utf8");
    fs.copyFileSync(iconPng, path.join(iconDir, "ompbuddy.png"));

    console.log(`building deb package for linux-${arch}…`);
    // External releases keep dpkg's default xz compression for the smallest size;
    // other builds use level 1 to cut CI packaging time.
    const level = externalRelease() ? [] : ["-z1"];
    run(dpkgDeb, ["--build", "--root-owner-group", ...level, debRoot, outFile], "生成 deb 安装包");
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
  return outFile;
}

function buildDmgInstaller({ releaseDir, arch, outFile }) {
  const appBundle = path.join(releaseDir, `${APP_NAME}.app`);
  if (!fs.existsSync(appBundle)) throw new Error(`未找到 ${appBundle}`);
  console.log(`building dmg image for darwin-${arch}…`);

  const hdiutil = spawnSync("hdiutil", ["version"], { stdio: "ignore" }).status === 0 ? "hdiutil" : null;
  if (hdiutil) {
    const staging = fs.mkdtempSync(path.join(os.tmpdir(), "ompbuddy-dmg-"));
    try {
      fs.cpSync(appBundle, path.join(staging, `${APP_NAME}.app`), { recursive: true, force: true });
      // Drag-and-drop target shown beside the app bundle when the .dmg is mounted.
      fs.symlinkSync("/Applications", path.join(staging, "Applications"));
      run(hdiutil, ["create", "-volname", APP_NAME, "-srcfolder", staging, "-ov", "-format", "UDZO", outFile], "生成 dmg 安装包");
    } finally {
      fs.rmSync(staging, { recursive: true, force: true });
    }
    return outFile;
  }

  // Pure-Go HFS+ + UDZO backend: works on Linux/Windows CI without a macOS runner.
  const mkdmg = ensureMkdmg();
  run(mkdmg, [
    "-volname", APP_NAME,
    "-app", appBundle,
    "-output", outFile,
    "-applications-symlink",
    "-volume-icon", path.join(root, "brand", "png", "icon-512.png"),
  ], "生成 dmg 安装包");
  return outFile;
}

/** Build a native installer for the current platform on top of the portable release directory. */
export function createInstallers({ platform, arch, releaseDir, version }) {
  const installerDir = path.join(root, "release");
  fs.mkdirSync(installerDir, { recursive: true });
  if (platform === "darwin") {
    const outFile = path.join(installerDir, `OmpBuddy-Setup-${version}-darwin-${arch}.dmg`);
    return [buildDmgInstaller({ releaseDir, arch, outFile })];
  }
  if (platform === "win32") {
    const outFile = path.join(installerDir, `OmpBuddy-Setup-${version}-win32-${arch}.exe`);
    return [buildNsisInstaller({
      releaseDir,
      version,
      arch,
      iconIco: path.join(root, "brand", "icon.ico"),
      outFile,
    })];
  }
  if (platform === "linux") {
    const debArch = arch === "arm64" ? "arm64" : "amd64";
    const outFile = path.join(installerDir, `ompbuddy_${version}_${debArch}.deb`);
    return [buildDebInstaller({
      releaseDir,
      version,
      arch,
      iconPng: path.join(root, "brand", "png", "icon-512.png"),
      outFile,
    })];
  }
  return [];
}
