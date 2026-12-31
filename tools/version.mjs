// Single-source-of-truth lockstep versioning for VexonTV.
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

export const PACKAGE_FILES = [
    "package.json",
    "apps/tv/package.json",
    "apps/web/package.json",
    "packages/shared/package.json",
]

export const CONFIG_XML_PATH = "apps/tv/config.xml"
export const UPDATES_SOURCE_PATH = "apps/tv/src/core/updates.ts"
export const SETTINGS_SOURCE_PATH = "apps/tv/src/screens/SettingsScreen.tsx"

export const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/
export const APP_VERSION_HARDCODE_RE = /APP_VERSION\s*=\s*["']\d+\.\d+\.\d+/
export const SETTINGS_VERSION_HARDCODE_RE = /VexonTV v\d+\.\d+\.\d+/

const WIDGET_OPEN_RE = /<widget\b[^>]*>/
const WIDGET_VERSION_ATTR_RE = /\bversion\s*=\s*(["'])([^"']*)\1/

export function isValidSemver(version) {
    return typeof version === "string" && SEMVER_RE.test(version)
}

export function stripPrerelease(version) {
    return version.split("-")[0]
}

export function normalizeVersionInput(input) {
    if (typeof input !== "string" || input.length === 0) {
        throw new Error("Version is required")
    }
    const version = input.startsWith("v") ? input.slice(1) : input
    if (!isValidSemver(version)) {
        throw new Error(`Invalid SemVer version: ${input}`)
    }
    return version
}

export function updatePackageJsonVersion(content, version) {
    const data = JSON.parse(content)
    data.version = version
    return `${JSON.stringify(data, null, 2)}\n`
}

export function readWidgetVersion(xml) {
    const widget = xml.match(WIDGET_OPEN_RE)
    if (!widget) return null
    const attr = widget[0].match(WIDGET_VERSION_ATTR_RE)
    if (!attr) return null
    return attr[2]
}

export function updateWidgetVersion(xml, version) {
    const core = stripPrereleaseSafe(version)
    const widget = xml.match(WIDGET_OPEN_RE)
    if (!widget) {
        throw new Error(`No <widget ...> tag found in ${CONFIG_XML_PATH}`)
    }
    if (!WIDGET_VERSION_ATTR_RE.test(widget[0])) {
        throw new Error(`No version attribute on <widget ...> in ${CONFIG_XML_PATH}`)
    }
    const updatedWidget = widget[0].replace(WIDGET_VERSION_ATTR_RE, `version="${core}"`)
    return xml.replace(WIDGET_OPEN_RE, updatedWidget)
}

function stripPrereleaseSafe(version) {
    if (!isValidSemver(version)) {
        throw new Error(`Invalid SemVer version: ${version}`)
    }
    return stripPrerelease(version)
}

function readJsonVersion(rootDir, file) {
    const fullPath = path.join(rootDir, file)
    const content = fs.readFileSync(fullPath, "utf8")
    const data = JSON.parse(content)
    return data.version
}

function checkSourceFile(rootDir, file, regex, description, errors) {
    const fullPath = path.join(rootDir, file)
    if (!fs.existsSync(fullPath)) {
        errors.push(`${file} is missing`)
        return
    }
    const content = fs.readFileSync(fullPath, "utf8")
    if (regex.test(content)) {
        errors.push(`${file} hardcodes a version (${description})`)
    }
}

export function checkVersions({ rootDir = process.cwd(), tag, skipSourceChecks = false } = {}) {
    const errors = []
    let rootVersion = null
    let tizenVersion = null

    try {
        rootVersion = readJsonVersion(rootDir, PACKAGE_FILES[0])
    } catch (error) {
        errors.push(`Cannot read ${PACKAGE_FILES[0]}: ${error.message}`)
    }

    if (rootVersion !== null && !isValidSemver(rootVersion)) {
        errors.push(`${PACKAGE_FILES[0]} has invalid SemVer version: ${String(rootVersion)}`)
    }

    if (rootVersion !== null) {
        for (const file of PACKAGE_FILES.slice(1)) {
            try {
                const version = readJsonVersion(rootDir, file)
                if (version !== rootVersion) {
                    errors.push(
                        `${file} version ${String(version)} does not match ${PACKAGE_FILES[0]} ${rootVersion}`,
                    )
                }
            } catch (error) {
                errors.push(`Cannot read ${file}: ${error.message}`)
            }
        }
    }

    const configPath = path.join(rootDir, CONFIG_XML_PATH)
    try {
        const xml = fs.readFileSync(configPath, "utf8")
        tizenVersion = readWidgetVersion(xml)
        if (tizenVersion === null) {
            errors.push(`${CONFIG_XML_PATH} has no <widget ... version="..."> attribute`)
        } else if (rootVersion !== null && isValidSemver(rootVersion)) {
            const expected = stripPrerelease(rootVersion)
            if (tizenVersion !== expected) {
                errors.push(
                    `${CONFIG_XML_PATH} version ${tizenVersion} does not match expected ${expected}`,
                )
            }
        }
    } catch (error) {
        errors.push(`Cannot read ${CONFIG_XML_PATH}: ${error.message}`)
    }

    if (!skipSourceChecks) {
        checkSourceFile(
            rootDir,
            UPDATES_SOURCE_PATH,
            APP_VERSION_HARDCODE_RE,
            "APP_VERSION",
            errors,
        )
        checkSourceFile(
            rootDir,
            SETTINGS_SOURCE_PATH,
            SETTINGS_VERSION_HARDCODE_RE,
            "VexonTV v...",
            errors,
        )
    }

    if (tag !== undefined && rootVersion !== null) {
        const expectedTag = `v${rootVersion}`
        if (tag !== expectedTag) {
            errors.push(`Tag ${tag} does not match expected ${expectedTag}`)
        }
    }

    return {
        ok: errors.length === 0,
        errors,
        version: rootVersion,
        tizenVersion,
    }
}

export function setVersion({ rootDir = process.cwd(), input } = {}) {
    const version = normalizeVersionInput(input)
    const tizenVersion = stripPrerelease(version)
    const updated = []

    for (const file of PACKAGE_FILES) {
        const fullPath = path.join(rootDir, file)
        if (!fs.existsSync(fullPath)) {
            throw new Error(`Missing ${file}`)
        }
        const content = fs.readFileSync(fullPath, "utf8")
        const next = updatePackageJsonVersion(content, version)
        fs.writeFileSync(fullPath, next, "utf8")
        updated.push(file)
    }

    const configPath = path.join(rootDir, CONFIG_XML_PATH)
    if (!fs.existsSync(configPath)) {
        throw new Error(`Missing ${CONFIG_XML_PATH}`)
    }
    const xml = fs.readFileSync(configPath, "utf8")
    const nextXml = updateWidgetVersion(xml, version)
    fs.writeFileSync(configPath, nextXml, "utf8")
    updated.push(CONFIG_XML_PATH)

    return { version, tizenVersion, updated }
}

export function printVersion({ rootDir = process.cwd() } = {}) {
    const version = readJsonVersion(rootDir, PACKAGE_FILES[0])
    if (!isValidSemver(version)) {
        throw new Error(`${PACKAGE_FILES[0]} has invalid SemVer version: ${String(version)}`)
    }
    return version
}

export function main(argv = process.argv.slice(2), { rootDir = process.cwd() } = {}) {
    const [command, ...rest] = argv

    if (command === "check") {
        let tag
        for (let i = 0; i < rest.length; i += 1) {
            if (rest[i] === "--tag") {
                if (rest[i + 1] === undefined) {
                    console.error("--tag requires a value")
                    return 1
                }
                tag = rest[i + 1]
                i += 1
            } else if (rest[i].startsWith("--tag=")) {
                tag = rest[i].slice("--tag=".length)
                if (tag.length === 0) {
                    console.error("--tag requires a value")
                    return 1
                }
            } else {
                console.error(`Unknown argument: ${rest[i]}`)
                return 1
            }
        }
        const result = checkVersions({ rootDir, tag })
        if (!result.ok) {
            for (const error of result.errors) {
                console.error(`Version error: ${error}`)
            }
            return 1
        }
        console.log(`Version OK: ${result.version} (Tizen config.xml: ${result.tizenVersion})`)
        return 0
    }

    if (command === "set") {
        if (rest.length !== 1) {
            console.error("Usage: node tools/version.mjs set <version>")
            return 1
        }
        try {
            const result = setVersion({ rootDir, input: rest[0] })
            for (const file of result.updated) {
                console.log(`Updated ${file}`)
            }
            console.log(
                `Version set to ${result.version} (Tizen config.xml: ${result.tizenVersion})`,
            )
            console.log(`Next: run \`pnpm check\`, commit, then \`git tag v${result.version}\``)
            return 0
        } catch (error) {
            console.error(`Version error: ${error.message}`)
            return 1
        }
    }

    if (command === "print") {
        try {
            console.log(printVersion({ rootDir }))
            return 0
        } catch (error) {
            console.error(`Version error: ${error.message}`)
            return 1
        }
    }

    console.error("Usage: node tools/version.mjs <check [--tag <tag>] | set <version> | print>")
    return 1
}

const isDirectRun =
    process.argv[1] !== undefined &&
    pathToFileURL(fs.realpathSync(process.argv[1])).href ===
        pathToFileURL(fs.realpathSync(fileURLToPath(import.meta.url))).href

if (isDirectRun) {
    process.exitCode = main()
}
