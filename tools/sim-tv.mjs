// Build @vexontv/tv and launch it in the official Samsung Tizen TV Web Simulator.
// Works on native Windows, WSL (invoking Windows Tizen Studio), macOS, and Linux.
import { execFileSync, spawn, spawnSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const TV_APP_DIR = path.join(ROOT_DIR, "apps", "tv")
const TV_DIST_DIR = path.join(TV_APP_DIR, "dist")
const TV_ASSETS = ["config.xml", "icon.png", "brand.png"]

const DEFAULT_TIZEN_VERSION = "8.0"
const DEFAULT_RESOLUTION = "1920X1080"

function isWsl() {
    if (process.platform !== "linux") return false
    if (process.env.WSL_DISTRO_NAME || process.env.WSL_INTEROP) return true
    try {
        return /microsoft/i.test(fs.readFileSync("/proc/version", "utf8"))
    } catch {
        return false
    }
}

function wslPathToWindows(linuxPath) {
    return execFileSync("wslpath", ["-w", linuxPath], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
    }).trim()
}

function windowsPathToWsl(winPath) {
    return execFileSync("wslpath", ["-u", winPath], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
    }).trim()
}

function queryWindowsEnv(expr) {
    try {
        return execFileSync("powershell.exe", ["-NoProfile", "-Command", expr], {
            encoding: "utf8",
            stdio: ["ignore", "pipe", "pipe"],
            timeout: 10000,
        }).trim()
    } catch {
        return ""
    }
}

function resolveEnvPath(raw, wsl) {
    if (!raw) return null
    const trimmed = raw.trim()
    if (!trimmed) return null
    if (wsl && (/^[A-Za-z]:[\\/]/.test(trimmed) || trimmed.startsWith("\\\\"))) {
        try {
            return windowsPathToWsl(trimmed)
        } catch {
            return trimmed
        }
    }
    return path.resolve(trimmed)
}

function expandSimulatorCandidate(candidate, isWindowsTarget) {
    if (!candidate) return []
    const exeName = isWindowsTarget ? "simulator.exe" : "simulator"
    const results = []
    try {
        const stat = fs.statSync(candidate)
        if (stat.isFile()) {
            results.push(candidate)
            return results
        }
        if (stat.isDirectory()) {
            results.push(
                path.join(candidate, exeName),
                path.join(candidate, "tools", "sec-tv-simulator", exeName),
                path.join(candidate, "data", "tools", "sec-tv-simulator", exeName),
            )
            if (process.platform === "darwin") {
                results.push(
                    path.join(candidate, "simulator.app", "Contents", "MacOS", "nwjs"),
                    path.join(
                        candidate,
                        "tools",
                        "sec-tv-simulator",
                        "simulator.app",
                        "Contents",
                        "MacOS",
                        "nwjs",
                    ),
                )
            }
            return results
        }
    } catch {
        // Candidate path does not exist; ignore.
    }
    return results
}

function findSimulator(wsl) {
    const isWindowsTarget = wsl || process.platform === "win32"
    const candidates = []

    const envSim = resolveEnvPath(process.env.TIZEN_SIMULATOR, wsl)
    const envStudio = resolveEnvPath(process.env.TIZEN_STUDIO, wsl)
    if (envSim) candidates.push(envSim)
    if (envStudio) candidates.push(envStudio)

    if (wsl) {
        candidates.push("/mnt/c/tizen-studio")
        const winUserProfile = queryWindowsEnv("$env:USERPROFILE")
        if (winUserProfile) {
            const wslHome = resolveEnvPath(winUserProfile, true)
            if (wslHome) candidates.push(path.join(wslHome, "tizen-studio"))
        }
    } else if (process.platform === "win32") {
        candidates.push("C:\\tizen-studio")
        if (process.env.USERPROFILE) {
            candidates.push(path.join(process.env.USERPROFILE, "tizen-studio"))
        }
        if (process.env.ProgramFiles) {
            candidates.push(path.join(process.env.ProgramFiles, "tizen-studio"))
        }
    } else {
        candidates.push(path.join(os.homedir(), "tizen-studio"), "/opt/tizen-studio")
    }

    for (const base of candidates) {
        for (const exe of expandSimulatorCandidate(base, isWindowsTarget)) {
            if (fs.existsSync(exe)) return exe
        }
    }
    return null
}

function getStagingDir(wsl) {
    if (wsl) {
        const winTemp = queryWindowsEnv("[IO.Path]::GetTempPath()")
        if (!winTemp) {
            throw new Error("Could not resolve Windows %TEMP% directory via powershell.exe")
        }
        const winStage = path.win32.join(winTemp, "vexontv-sim")
        return {
            fsDir: windowsPathToWsl(winStage),
            winDir: winStage,
        }
    }
    const dir = path.join(os.tmpdir(), "vexontv-sim")
    return {
        fsDir: dir,
        winDir: process.platform === "win32" ? dir : null,
    }
}

function stageApp(stageDir) {
    const indexHtml = path.join(TV_DIST_DIR, "index.html")
    if (!fs.existsSync(indexHtml)) {
        throw new Error("Missing apps/tv/dist/index.html; run without --no-build first")
    }
    fs.rmSync(stageDir, { recursive: true, force: true })
    fs.mkdirSync(stageDir, { recursive: true })
    fs.cpSync(TV_DIST_DIR, stageDir, { recursive: true })
    for (const asset of TV_ASSETS) {
        const src = path.join(TV_APP_DIR, asset)
        if (!fs.existsSync(src)) {
            throw new Error(`Missing apps/tv/${asset}`)
        }
        fs.copyFileSync(src, path.join(stageDir, asset))
    }
}

function toFileUrl(filePath, isWindowsPath) {
    if (isWindowsPath) {
        const normalized = filePath.replace(/\\/g, "/")
        return `file:///${encodeURI(normalized)}`
    }
    return pathToFileURL(filePath).href
}

function psSingleQuote(value) {
    return `'${value.replace(/'/g, "''")}'`
}

function parseArgs(argv) {
    const opts = {
        build: true,
        help: false,
        tizenVersion: process.env.TIZEN_TV_VERSION || DEFAULT_TIZEN_VERSION,
        resolution: (process.env.TIZEN_TV_RESOLUTION || DEFAULT_RESOLUTION).toUpperCase(),
    }

    for (let i = 0; i < argv.length; i += 1) {
        const arg = argv[i]
        if (arg === "--no-build") {
            opts.build = false
        } else if (arg === "-h" || arg === "--help") {
            opts.help = true
        } else if (arg === "--tizen-version" && argv[i + 1]) {
            opts.tizenVersion = argv[i + 1]
            i += 1
        } else if (arg.startsWith("--tizen-version=")) {
            opts.tizenVersion = arg.slice("--tizen-version=".length)
        } else if (arg === "--resolution" && argv[i + 1]) {
            opts.resolution = argv[i + 1].toUpperCase()
            i += 1
        } else if (arg.startsWith("--resolution=")) {
            opts.resolution = arg.slice("--resolution=".length).toUpperCase()
        } else {
            throw new Error(`Unknown option: ${arg}`)
        }
    }

    return opts
}

function printHelp() {
    console.log(`Usage: pnpm sim:tv [options]

Build @vexontv/tv and launch it in the Samsung Tizen TV Web Simulator.

Options:
  --no-build               Skip \`pnpm build:tv\` and reuse apps/tv/dist
  --tizen-version <ver>    Target Tizen TV version (default: ${DEFAULT_TIZEN_VERSION})
  --resolution <WxH>       Simulator resolution (default: ${DEFAULT_RESOLUTION})
  -h, --help               Show this help

Environment variables:
  TIZEN_STUDIO             Path to Tizen Studio install (e.g. C:\\tizen-studio or ~/tizen-studio)
  TIZEN_SIMULATOR          Direct path to sec-tv-simulator executable or directory
  TIZEN_TV_VERSION         Default for --tizen-version
  TIZEN_TV_RESOLUTION      Default for --resolution`)
}

function runBuild() {
    const pnpmCmd = process.platform === "win32" ? "pnpm.cmd" : "pnpm"
    const res = spawnSync(pnpmCmd, ["build:tv"], {
        cwd: ROOT_DIR,
        stdio: "inherit",
    })
    if (res.status !== 0) {
        process.exit(res.status ?? 1)
    }
}

function launchSimulator({ simPath, staging, tizenVersion, resolution, wsl }) {
    const indexFile = staging.winDir
        ? path.win32.join(staging.winDir, "index.html")
        : path.join(staging.fsDir, "index.html")
    const fileUrl = toFileUrl(indexFile, Boolean(staging.winDir))

    const simArgs = [
        `--file=${fileUrl}`,
        "--platform=tizentv",
        `--tizentvversion=${tizenVersion}`,
        `--resolution=${resolution}`,
    ]

    if (wsl) {
        const winSimExe = wslPathToWindows(simPath)
        const winSimDir = path.win32.dirname(winSimExe)
        const psArgs = simArgs.map(psSingleQuote).join(",")
        const psScript = [
            "Get-Process simulator -ErrorAction SilentlyContinue | Stop-Process -Force",
            `Start-Process -FilePath ${psSingleQuote(winSimExe)} -ArgumentList ${psArgs} -WorkingDirectory ${psSingleQuote(winSimDir)}`,
        ].join("; ")

        const res = spawnSync("powershell.exe", ["-NoProfile", "-Command", psScript], {
            stdio: ["ignore", "inherit", "inherit"],
            timeout: 15000,
        })
        if (res.status !== 0) {
            throw new Error(`Failed to launch simulator via powershell.exe (exit ${res.status})`)
        }
        console.log(`Launched Samsung TV Simulator (${tizenVersion}, ${resolution}): ${fileUrl}`)
        return
    }

    if (process.platform === "win32") {
        spawnSync("taskkill", ["/F", "/IM", "simulator.exe"], { stdio: "ignore" })
    }

    const child = spawn(simPath, simArgs, {
        cwd: path.dirname(simPath),
        detached: true,
        stdio: "ignore",
    })
    child.unref()
    console.log(`Launched Samsung TV Simulator (${tizenVersion}, ${resolution}): ${fileUrl}`)
}

function main() {
    let opts
    try {
        opts = parseArgs(process.argv.slice(2))
    } catch (error) {
        console.error(error.message)
        console.error("Run `pnpm sim:tv --help` for usage.")
        return 1
    }

    if (opts.help) {
        printHelp()
        return 0
    }

    const wsl = isWsl()
    const simPath = findSimulator(wsl)
    if (!simPath) {
        console.error("Could not find Samsung Tizen TV Web Simulator (sec-tv-simulator).")
        console.error(
            "Install TV Extension via Tizen Studio Package Manager, or set TIZEN_STUDIO / TIZEN_SIMULATOR.",
        )
        return 1
    }

    if (opts.build) {
        runBuild()
    }

    const staging = getStagingDir(wsl)
    stageApp(staging.fsDir)
    launchSimulator({
        simPath,
        staging,
        tizenVersion: opts.tizenVersion,
        resolution: opts.resolution,
        wsl,
    })
    return 0
}

process.exitCode = main()
