import js from "@eslint/js"
import globals from "globals"
import tseslint from "typescript-eslint"

const sharedRules = {
    "no-var": "error",
    "prefer-const": "error",
    "prefer-template": "error",
    "object-shorthand": ["error", "properties"],
}

const sourceFiles = ["apps/*/src/**/*.{ts,tsx}", "packages/*/src/**/*.{ts,tsx}", "tools/*.{js,mjs}"]

const tsFiles = ["apps/*/src/**/*.{ts,tsx}", "packages/*/src/**/*.{ts,tsx}"]

export default tseslint.config(
    {
        ignores: [
            "dist/",
            "apps/*/dist/",
            "apps/*/.astro/",
            ".wrangler/",
            "node_modules/",
            "vendor/",
        ],
    },
    {
        ...js.configs.recommended,
        files: sourceFiles,
    },
    ...tseslint.configs.recommended.map((config) => ({
        ...config,
        files: tsFiles,
    })),
    {
        files: tsFiles,
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: "module",
            globals: globals.browser,
        },
        rules: {
            ...sharedRules,
            "no-unused-vars": "off",
            "@typescript-eslint/no-unused-vars": [
                "error",
                {
                    argsIgnorePattern: "^_",
                    varsIgnorePattern: "^_",
                    caughtErrorsIgnorePattern: "^_",
                },
            ],
        },
    },
    {
        files: ["tools/*.mjs"],
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: "module",
            globals: globals.node,
        },
        rules: {
            ...sharedRules,
            "no-unused-vars": [
                "error",
                { args: "none", varsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_" },
            ],
        },
    },
    {
        files: ["tools/*.js"],
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: "script",
            globals: globals.node,
        },
        rules: {
            ...sharedRules,
            "no-unused-vars": [
                "error",
                { args: "none", varsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_" },
            ],
        },
    },
)
