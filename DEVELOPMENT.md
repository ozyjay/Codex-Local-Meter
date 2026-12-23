# Codex Local Meter Development

This document is for maintaining, packaging, and publishing Codex Local Meter. The user-facing README stays focused on what the extension does and how to use it.

## Install

Use Node.js 24 and install dependencies:

```powershell
npm install
```

Packaging and publishing scripts use PowerShell Core (`pwsh`). On macOS or Linux, install PowerShell Core before running those commands.

## Common Commands

| Script | What it does | When to use it |
| --- | --- | --- |
| `npm run compile` | Runs `tsc -p ./` and writes compiled output to `out/`. | After TypeScript changes and before packaging. |
| `npm run watch` | Runs the TypeScript compiler in watch mode. | While actively editing TypeScript. |
| `npm run lint` | Runs ESLint over `src/**/*.ts`. | After source changes, before release packaging. |
| `npm run unit-test` | Runs the compiled Mocha unit tests for parser, calculator, and status text logic. | For logic-only changes. Run `npm run compile` first if `out/` is stale. |
| `npm test` | Compiles a temporary `.test-out/` extension, then runs the VS Code extension-host test runner. | When activation, commands, or VS Code APIs are touched. |
| `npm run vscode:prepublish` | Compiles the extension. | Used by VS Code packaging workflows. |
| `npm run package:vsix` | Builds a local `.vsix` package. | Before manually installing or publishing a package. |
| `npm run package:patch`, `package:minor`, or `package:major` | Bumps the selected version, then builds a local `.vsix` package. | Preparing a versioned release package. |
| `npm run publish:vsix` | Packages, publishes, and verifies the current version. | Publishing without a version bump. |
| `npm run publish:patch`, `publish:minor`, or `publish:major` | Bumps the selected version, packages, publishes, and verifies it. | Marketplace release flow after `vsce` authentication. |

Examples:

```powershell
npm run compile
npm run lint
npm run unit-test
npm test
```

`npm test` launches a VS Code Electron test instance from the temporary `.test-out/` folder. This keeps the normal `out/` build separate so testing can proceed while VS Code has files in `out/` open. `.test-out/` is generated and ignored by Git. The runner may print harmless VS Code/Electron environment warnings; treat the run as successful when it ends with `passing` and exit code `0`.

The project pins VSCE `4.1.2-15` for its patched `minimatch` dependency and updated Secretlint integration. Check the installed version with:

```powershell
npx vsce --version
```

The npm `latest` tag currently resolves to `4.1.1`, which still declares the deprecated Secretlint preset. The `minimatch@10` override under VSCE in `package.json` keeps that dependency patched if VSCE is downgraded. For routine installs, run `npm install` from the repository root to use the pinned version. If the pin was overwritten, restore it with this command:

```powershell
npm install --save-dev --save-exact @vscode/vsce@4.1.2-15
```

When switching to a stable release that includes both fixes, verify it with a clean install, `npm audit`, and `npm run package:vsix`.

## Image Assets

The `images/` directory contains both hand-authored source files and generated outputs.

| File | Kind | How to update |
| --- | --- | --- |
| `icon-mono.svg` | **Source** — hand-authored | Edit directly. Monochrome filled paths only (no stroke, no colour); font renderers discard those. |
| `icon.svg` | **Source** — hand-authored | Edit directly. Full-colour version used as the marketplace/extension thumbnail. |
| `codex-local-meter.woff` | **Generated** from `icon-mono.svg` | Rebuilt by `scripts/RebuildVsix.ps1` via `scripts/buildIconFont.mjs`. Do not hand-edit or commit. |
| `icon.png` | **Generated** from `icon.svg` | Rebuilt automatically by `scripts/RebuildVsix.ps1` via `@resvg/resvg-js-cli`. Do not hand-edit or commit. |

The status bar glyph source, `icon-mono.svg`, must use plain filled paths that the font generator can embed. The VS Code Marketplace and the Extensions panel use the coloured `icon.svg`.

Git ignores generated icons. Recreate them from the SVG sources when packaging.

## Packaging

Package locally:

```powershell
npm run package:vsix
```

`package:vsix` calls `scripts/RebuildVsix.ps1`, which compiles, lints, runs unit tests, and then runs `npx vsce package`.

Version-bump packaging scripts:

| Script | Use when |
| --- | --- |
| `npm run package:patch` | Fixes or small internal changes, for example `0.1.1` -> `0.1.2`. |
| `npm run package:minor` | New backward-compatible features, for example `0.1.1` -> `0.2.0`. |
| `npm run package:major` | Breaking changes, for example `0.1.1` -> `1.0.0`. |

These scripts query the VS Code Marketplace for the current published version, compute the next version from that value, update `package.json` and `package-lock.json` with `npm version <next-version> --no-git-tag-version`, then run the same compile, lint, unit-test, and package flow. If the local package version already matches the computed next version, the script skips `npm version` and continues packaging. If the Marketplace version cannot be found, the script stops before changing the local version.

The package script checks native command exit codes explicitly and stops if asset generation, compilation, lint, tests or `vsce package` fails.

You can also call the packaging script directly when you need options:

```powershell
pwsh -NoProfile -ExecutionPolicy Bypass -File ./scripts/RebuildVsix.ps1 -Install
pwsh -NoProfile -ExecutionPolicy Bypass -File ./scripts/RebuildVsix.ps1 -SkipLint
pwsh -NoProfile -ExecutionPolicy Bypass -File ./scripts/RebuildVsix.ps1 -SkipUnitTests
pwsh -NoProfile -ExecutionPolicy Bypass -File ./scripts/RebuildVsix.ps1 -VersionBump patch
```

Use the skip flags only for local iteration. Release packages should run lint and unit tests.

## Publishing

Publish to the VS Code Marketplace from a terminal:

1. Authenticate `vsce`.

   ```powershell
   npx vsce login CrunchyCodes
   ```

   For local publishing with a Personal Access Token, create the token under the CrunchyCodes Azure DevOps organization:

   1. Open <https://dev.azure.com/crunchycodes/>.
   2. Use the profile menu to open **Personal access tokens**.
   3. Create a new token for the `crunchycodes` organization.
   4. Choose **Custom defined** scopes.
   5. Enable **Marketplace** -> **Manage**.
   6. Copy the token immediately; Azure DevOps will not show it again.

   If you have recently logged in, there is no need to do this. Paste the PAT when prompted. Do not commit or store the token in this repository. Microsoft's current publishing docs note that global Azure DevOps PATs are retired on December 1, 2026; for automated publishing, prefer Microsoft Entra ID with `vsce publish --azure-credential`.

2. Run the publish wrapper with the right version bump:

   ```powershell
   npm run publish:patch
   ```

   Use `publish:minor` or `publish:major` instead when the change warrants it. Use `npm run publish:vsix` to publish without bumping the version.

   The wrapper calls the existing package flow, finds the newest generated `.vsix`, runs `npx vsce publish --packagePath <file>`, then verifies the Marketplace item with:

   ```powershell
   npx vsce show CrunchyCodes.codex-local-meter
   ```

   To invoke the underlying publish script directly, use:

   ```powershell
   pwsh -NoProfile -ExecutionPolicy Bypass -File ./scripts/PublishVsix.ps1
   pwsh -NoProfile -ExecutionPolicy Bypass -File ./scripts/PublishVsix.ps1 -VersionBump patch
   pwsh -NoProfile -ExecutionPolicy Bypass -File ./scripts/PublishVsix.ps1 -VersionBump minor
   pwsh -NoProfile -ExecutionPolicy Bypass -File ./scripts/PublishVsix.ps1 -VersionBump major
   ```

   `PublishVsix.ps1` packages the current version when `-VersionBump` is omitted (or `none`), or uses the corresponding version-bump packaging flow before publishing. It publishes the newest generated `.vsix` and then verifies the Marketplace item. Pass `-Help` to display the script's usage summary.

3. Also check the Marketplace page: <https://marketplace.visualstudio.com/items?itemName=CrunchyCodes.codex-local-meter>

Official publishing reference: <https://code.visualstudio.com/api/working-with-extensions/publishing-extension>

## Project Layout

- `src/extension.ts` activates the extension, registers commands, starts refresh timers, and wires watchers.
- `src/codexReader.ts` reads local Codex JSONL session files and extracts privacy-safe usage events.
- `src/usageCalculator.ts` aggregates usage windows and rate-limit values.
- `src/statusBar.ts` formats the status bar item and tooltip.
- `src/detailsPanel.ts` renders the details webview.
- `src/diagnostics.ts` writes privacy-safe diagnostics.
- `src/settingsManager.ts` reads and clamps VS Code settings.

## Packaging Notes

The extension manifest points at `out/extension.js`, so compile before packaging. The packaged extension details page is rendered from `README.md`; maintainer-only notes in `DEVELOPMENT.md` are excluded by `.vscodeignore`. If VS Code still shows "No README available", rebuild the `.vsix` and reinstall the newly packaged file.
