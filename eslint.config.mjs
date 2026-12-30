import js from "@eslint/js"
import globals from "globals"
import tseslint from "typescript-eslint"

const sharedRules = {
    "no-var": "error",
    "prefer-const": "error",
    "prefer-template": "error",
    "object-shorthand": ["error", "properties"],
}

export default tseslint.config(
    { ignores: ["dist/", "node_modules/", "vendor/"] },
    {
        ...js.configs.recommended,
        files: ["src/**/*.{ts,tsx}", "tools/*.{js,mjs}"],
    },
    ...tseslint.configs.recommended.map((config) => ({
        ...config,
        files: ["src/**/*.{ts,tsx}"],
    })),
    {
        files: ["src/**/*.{ts,tsx}"],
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
        files: ["tools/*.{js,mjs}"],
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
