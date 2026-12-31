import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import test from "node:test"

import {
    CONFIG_XML_PATH,
    PACKAGE_FILES,
    SETTINGS_SOURCE_PATH,
    UPDATES_SOURCE_PATH,
    checkVersions,
    isValidSemver,
    main,
    normalizeVersionInput,
    readWidgetVersion,
    setVersion,
} from "./version.mjs"

const CONFIG_XML = `<?xml version="1.0" encoding="UTF-8"?>
<widget xmlns="http://www.w3.org/ns/widgets" xmlns:tizen="http://tizen.org/ns/widgets"
\tid="http://vexontv.local/VexonTV" version="2.0.0" viewmodes="maximized">
\t<tizen:application id="ts9k4m2w8p.VexonTV" package="ts9k4m2w8p" required_version="2.3" />
\t<content src="index.html" />
</widget>
`

function makeFixture({
    version = "2.0.0-alpha.0",
    tizenVersion = "2.0.0",
    updates,
    settings,
} = {}) {
    const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "vexontv-version-"))
    for (const file of PACKAGE_FILES) {
        const fullPath = path.join(rootDir, file)
        fs.mkdirSync(path.dirname(fullPath), { recursive: true })
        const data = { name: file, version, private: true }
        fs.writeFileSync(fullPath, `${JSON.stringify(data, null, 2)}\n`, "utf8")
    }

    const configPath = path.join(rootDir, CONFIG_XML_PATH)
    fs.mkdirSync(path.dirname(configPath), { recursive: true })
    const xml = CONFIG_XML.replace('version="2.0.0"', `version="${tizenVersion}"`)
    fs.writeFileSync(configPath, xml, "utf8")

    const updatesPath = path.join(rootDir, UPDATES_SOURCE_PATH)
    fs.mkdirSync(path.dirname(updatesPath), { recursive: true })
    fs.writeFileSync(updatesPath, updates ?? `export const APP_VERSION = __APP_VERSION__\n`, "utf8")

    const settingsPath = path.join(rootDir, SETTINGS_SOURCE_PATH)
    fs.mkdirSync(path.dirname(settingsPath), { recursive: true })
    fs.writeFileSync(
        settingsPath,
        settings ?? `export const label = \`VexonTV \${APP_VERSION}\`\n`,
        "utf8",
    )

    return rootDir
}

function cleanup(rootDir) {
    fs.rmSync(rootDir, { recursive: true, force: true })
}

test("valid lockstep check passes", () => {
    const rootDir = makeFixture()
    try {
        const result = checkVersions({ rootDir })
        assert.equal(result.ok, true)
        assert.deepEqual(result.errors, [])
        assert.equal(result.version, "2.0.0-alpha.0")
        assert.equal(result.tizenVersion, "2.0.0")
    } finally {
        cleanup(rootDir)
    }
})

test("mismatched package version fails", () => {
    const rootDir = makeFixture()
    try {
        const file = path.join(rootDir, "apps/web/package.json")
        const data = JSON.parse(fs.readFileSync(file, "utf8"))
        data.version = "1.9.0"
        fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`, "utf8")
        const result = checkVersions({ rootDir })
        assert.equal(result.ok, false)
        assert.match(result.errors.join("\n"), /apps\/web\/package\.json/)
    } finally {
        cleanup(rootDir)
    }
})

test("mismatched config.xml version fails", () => {
    const rootDir = makeFixture({ tizenVersion: "1.9.0" })
    try {
        const result = checkVersions({ rootDir })
        assert.equal(result.ok, false)
        assert.match(result.errors.join("\n"), /config\.xml/)
    } finally {
        cleanup(rootDir)
    }
})

test("--tag match passes and mismatch fails", () => {
    const rootDir = makeFixture()
    try {
        assert.equal(checkVersions({ rootDir, tag: "v2.0.0-alpha.0" }).ok, true)
        const bad = checkVersions({ rootDir, tag: "v2.0.0" })
        assert.equal(bad.ok, false)
        assert.match(bad.errors.join("\n"), /Tag v2\.0\.0/)

        const logs = []
        const originalLog = console.log
        const originalError = console.error
        try {
            console.log = (msg) => logs.push(msg)
            console.error = () => {}
            assert.equal(main(["check", "--tag", "v2.0.0-alpha.0"], { rootDir }), 0)
            assert.equal(main(["check", "--tag", "v2.0.0"], { rootDir }), 1)
        } finally {
            console.log = originalLog
            console.error = originalError
        }
        assert.match(logs[0], /Version OK: 2\.0\.0-alpha\.0 \(Tizen config\.xml: 2\.0\.0\)/)
    } finally {
        cleanup(rootDir)
    }
})

test("set updates all package.json files and config.xml only", () => {
    const rootDir = makeFixture()
    try {
        const result = setVersion({ rootDir, input: "2.1.0" })
        assert.equal(result.version, "2.1.0")
        assert.equal(result.tizenVersion, "2.1.0")
        for (const file of PACKAGE_FILES) {
            const data = JSON.parse(fs.readFileSync(path.join(rootDir, file), "utf8"))
            assert.equal(data.version, "2.1.0")
            const raw = fs.readFileSync(path.join(rootDir, file), "utf8")
            assert.ok(raw.endsWith("\n"))
        }
        const xml = fs.readFileSync(path.join(rootDir, CONFIG_XML_PATH), "utf8")
        assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>'))
        assert.ok(xml.includes('version="2.1.0"'))
        assert.ok(xml.includes('required_version="2.3"'))
        assert.equal(readWidgetVersion(xml), "2.1.0")
        assert.equal(checkVersions({ rootDir }).ok, true)
    } finally {
        cleanup(rootDir)
    }
})

test("set strips prerelease suffix in config.xml", () => {
    const rootDir = makeFixture()
    try {
        setVersion({ rootDir, input: "2.1.0-beta.2" })
        const xml = fs.readFileSync(path.join(rootDir, CONFIG_XML_PATH), "utf8")
        assert.ok(xml.includes('version="2.1.0"'))
        assert.ok(!xml.includes("2.1.0-beta.2"))
        assert.ok(xml.includes('required_version="2.3"'))
        assert.equal(checkVersions({ rootDir }).ok, true)
    } finally {
        cleanup(rootDir)
    }
})

test("set accepts single leading v and rejects invalid SemVer", () => {
    const rootDir = makeFixture()
    try {
        assert.equal(normalizeVersionInput("v2.2.0"), "2.2.0")
        setVersion({ rootDir, input: "v2.2.0" })
        assert.equal(checkVersions({ rootDir }).ok, true)

        for (const bad of ["2.0", "v", "2.0.0+build1", "vv2.0.0", "beta"]) {
            assert.equal(isValidSemver(bad), false)
            assert.throws(() => setVersion({ rootDir, input: bad }), /Invalid SemVer/)
        }
        assert.equal(isValidSemver("2.0.0-alpha.0"), true)
        assert.equal(isValidSemver("2.0.0-alpha.0+build"), false)
    } finally {
        cleanup(rootDir)
    }
})

test("hardcoded source versions fail check", () => {
    const rootDir = makeFixture({
        updates: `export const APP_VERSION = "2.0.0"\n`,
        settings: `export const label = "VexonTV v2.0.0"\n`,
    })
    try {
        const result = checkVersions({ rootDir })
        assert.equal(result.ok, false)
        const errors = result.errors.join("\n")
        assert.match(errors, /updates\.ts/)
        assert.match(errors, /SettingsScreen\.tsx/)
    } finally {
        cleanup(rootDir)
    }
})
