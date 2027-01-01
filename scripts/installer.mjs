import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { root } from "./build.mjs";

const APP_NAME = "OmpBuddy";
const APP_ID = "com.ompbuddy.app";
const NSIS_BUNDLE_VERSION = "3.13";
const NSIS_BUNDLE_SHA256 = "c18e9ad9684cf4c5bbd7b768cbf1b056d40771d7bd9ae1b513346452decf89d2";
const NSIS_BUNDLE_URL =
  "https://github.com/electron-userland/electron-builder-binaries/releases/download/nsis%402.0.4/nsis-bundle-3.13.tar.gz";

function run(command, args, label, env) {
  const result = spawnSync(command, args, {
    stdio: "inherit",
    windowsHide: true,
    ...(env ? { env: { ...process.env, ...env } } : {}),
  });
  if (result.error) throw new Error(`${label} 启动失败：${result.error.message}`);
  if (result.status !== 0) throw new Error(`${label} 失败（exit=${result.status}）`);
}

function sha256(file) {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

/** Fetch the pinned NSIS bundle once and cache it under node_modules/.cache. */
function ensureMakensis() {
  const cacheDir = path.join(root, "node_modules", ".cache", `ompbuddy-nsis-${NSIS_BUNDLE_VERSION}`);
  const makensis = path.join(cacheDir, "nsis-bundle", "windows", "makensis.exe");
  if (fs.existsSync(makensis)) return makensis;

  const archive = path.join(cacheDir, `nsis-bundle-${NSIS_BUNDLE_VERSION}.tar.gz`);
  fs.mkdirSync(cacheDir, { recursive: true });
  if (!fs.existsSync(archive) || sha256(archive) !== NSIS_BUNDLE_SHA256) {
    console.log("fetching NSIS toolchain…");
    run("curl", ["-fL", "--retry", "3", "-o", archive, NSIS_BUNDLE_URL], "下载 NSIS 工具链");
    if (sha256(archive) !== NSIS_BUNDLE_SHA256) {
      fs.rmSync(archive, { force: true });
      throw new Error("NSIS 工具链 SHA-256 校验失败");
    }
  }
  // Prefer Windows' native bsdtar: MSYS/GNU tar mangles "D:\..." paths.
  const systemTar = process.platform === "win32"
    ? path.join(process.env.SystemRoot || process.env.WINDIR || "C:\\Windows", "System32", "tar.exe")
    : null;
  const tarCommand = systemTar && fs.existsSync(systemTar) ? systemTar : "tar";
  const tarArgs = tarCommand === "tar" && process.platform === "win32" ? ["--force-local"] : [];
  run(tarCommand, [...tarArgs, "-xzf", archive, "-C", cacheDir], "解压 NSIS 工具链");
  if (!fs.existsSync(makensis)) throw new Error(`解压后未找到 ${makensis}`);
  return makensis;
}

function nsisQuote(value) {
  return `"${String(value).replace(/"/g, '$\\"')}"`;
}

function fourPartVersion(version) {
  const parts = String(version).split(".").map((part) => parseInt(part, 10) || 0);
  while (parts.length < 4) parts.push(0);
  return parts.slice(0, 4).join(".");
}

function buildNsisInstaller({ releaseDir, version, arch, iconIco, outFile }) {
  const makensis = ensureMakensis();
  const nsisDir = path.dirname(makensis);
  const fileVersion = fourPartVersion(version);
  const uninstallKey = `Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${APP_NAME}`;
  const script = [
    '!include "MUI2.nsh"',
    '!include "FileFunc.nsh"',
    "",
    `Name "${APP_NAME}"`,
    `OutFile ${nsisQuote(outFile)}`,
    `InstallDir "$LOCALAPPDATA\\Programs\\${APP_NAME}"`,
    `InstallDirRegKey HKCU "${uninstallKey}" "InstallLocation"`,
    "RequestExecutionLevel user",
    "SetCompressor /SOLID lzma",
    "SetCompressorDictSize 64",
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
    run(makensis, ["/NOCD", "/V2", scriptFile], "生成 NSIS 安装包", { NSISDIR: nsisDir });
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
    run(dpkgDeb, ["--build", "--root-owner-group", debRoot, outFile], "生成 deb 安装包");
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
  return outFile;
}

function buildDmgInstaller({ releaseDir, arch, outFile }) {
  const hdiutil = spawnSync("hdiutil", ["version"], { stdio: "ignore" }).status === 0 ? "hdiutil" : null;
  if (!hdiutil) throw new Error("macOS 打包需要 hdiutil");

  const appBundle = path.join(releaseDir, `${APP_NAME}.app`);
  if (!fs.existsSync(appBundle)) throw new Error(`未找到 ${appBundle}`);

  const staging = fs.mkdtempSync(path.join(os.tmpdir(), "ompbuddy-dmg-"));
  try {
    fs.cpSync(appBundle, path.join(staging, `${APP_NAME}.app`), { recursive: true, force: true });
    // Drag-and-drop target shown beside the app bundle when the .dmg is mounted.
    fs.symlinkSync("/Applications", path.join(staging, "Applications"));
    console.log(`building dmg image for darwin-${arch}…`);
    run(hdiutil, ["create", "-volname", APP_NAME, "-srcfolder", staging, "-ov", "-format", "UDZO", outFile], "生成 dmg 安装包");
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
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
