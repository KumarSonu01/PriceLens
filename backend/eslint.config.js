const security = require("eslint-plugin-security");

module.exports = [
  {
    ignores: ["node_modules/**", "debug/**"],
  },
  {
    files: ["src/**/*.js"],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "commonjs",
    },
    plugins: {
      security,
    },
    rules: {
      ...security.configs.recommended.rules,
      "no-unused-vars": ["warn", { argsIgnorePattern: "^_" }],
    },
  },
];
