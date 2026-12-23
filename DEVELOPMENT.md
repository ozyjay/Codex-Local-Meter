# Codex Local Meter Development

This document is for maintaining, packaging, and publishing Codex Local Meter. The user-facing README stays focused on what the extension does and how to use it.

## Install

Use Node.js 24. From the repository root, install the versions recorded in `package-lock.json`.

```powershell
npm ci
```

Use `npm install` when updating dependencies and review the resulting lockfile changes. The local packaging and publishing scripts require PowerShell Core (`pwsh`). See [Release with GitHub Actions](#release-with-github-actions) for the standard Marketplace release process.

### VSCE dependencies

The packaging scripts use the repository's `@vscode/vsce` dependency. Use these commands to check the resolved version and audit the dependency tree.

```powershell
npm ls @vscode/vsce minimatch
npm audit
```

VSCE `4.1.1` still depends on the deprecated Secretlint preset. The override in `package.json` resolves VSCE's `minimatch@10` dependency to a patched `11.x` release. VSCE `4.1.2-15` already uses Secretlint 14 and `minimatch` 11. An explicit install with `@latest` updates the manifest and lockfile, and can select the stable build with the deprecated preset. When changing VSCE, run `npm ci`, `npm audit` and `npm run package:vsix` to verify the new dependency tree and packaging.

## Common Commands

| Script | What it does | When to use it |
| --- | --- | --- |
| `npm run compile` | Runs `tsc -p ./` and writes compiled output to `out/`. | After TypeScript changes and before packaging. |
| `npm run watch` | Runs the TypeScript compiler in watch mode. | While actively editing TypeScript. |
| `npm run lint` | Runs ESLint over `src/**/*.ts`. | After source changes, before release packaging. |
| `npm run unit-test` | Runs the compiled Mocha unit tests for parser, calculator, and status text logic. | For logic-only changes. Run `npm run compile` first if `out/` is stale. |
| `npm test` | Compiles a temporary `.test-out/` extension, then runs the VS Code extension-host test runner. | When activation, commands, or VS Code APIs are touched. |
| `npm run vscode:prepublish` | Compiles the extension. | Used by VS Code packaging workflows. |
| `npm run package:vsix` | Builds a local `.vsix` package. | Building a VSIX locally for installation or testing. |
| `npm run package:patch`, `package:minor`, or `package:major` | Bumps the selected version, then builds a local `.vsix` package. | Preparing a versioned package locally. |
| `npm run publish:vsix` | Packages, publishes, and verifies the current version. | Optional local publishing with Microsoft Entra ID and the current manifest version. |
| `npm run publish:patch`, `publish:minor`, or `publish:major` | Bumps the selected version, packages, publishes, and verifies it. | Optional local publishing with Microsoft Entra ID and a version bump. |

Run the local checks from the repository root.

```powershell
npm run compile
npm run lint
npm run unit-test
npm test
```

`npm test` rebuilds the test extension in `.test-out/` and launches an isolated VS Code Electron instance. It copies the generated icons if they exist and uses `.vscode-test/` for the VS Code download and test profile. Use the test summary and exit code to assess the run.

For interactive debugging, choose **Run Extension** in VS Code's Run and Debug view. The launch configuration compiles to `out/` before starting the extension host.

## Image Assets

The `images/` directory contains both hand-authored source files and generated outputs.

| File | Kind | How to update |
| --- | --- | --- |
| `icon-mono.svg` | **Source** — hand-authored | Edit directly. Use plain filled paths without strokes or colour attributes. |
| `icon.svg` | **Source** — hand-authored | Edit directly. Full-colour version used as the marketplace/extension thumbnail. |
| `codex-local-meter.woff` | **Generated** from `icon-mono.svg` | Rebuilt by `scripts/RebuildVsix.ps1` via `scripts/buildIconFont.mjs`. Do not hand-edit or commit. |
| `icon.png` | **Generated** from `icon.svg` | Rebuilt automatically by `scripts/RebuildVsix.ps1` via `@resvg/resvg-js-cli`. Do not hand-edit or commit. |

Git ignores the generated WOFF and PNG. The packaging script rebuilds both from their SVG sources.

## Packaging

Build a local package with the repository's packaging script.

```powershell
npm run package:vsix
```

`package:vsix` calls `scripts/RebuildVsix.ps1`, which regenerates the icons, compiles, runs lint and unit tests, then creates a VSIX in the repository root. Run `npm test` separately for the extension-host suite.

To bump the version and build a VSIX locally in one step, use one of these commands. For a Marketplace release through GitHub Actions, follow the [release instructions](#release-with-github-actions).

| Script | Use when |
| --- | --- |
| `npm run package:patch` | Fixes or small internal changes, for example `0.1.1` -> `0.1.2`. |
| `npm run package:minor` | New backward-compatible features, for example `0.1.1` -> `0.2.0`. |
| `npm run package:major` | Breaking changes, for example `0.1.1` -> `1.0.0`. |

These scripts query the VS Code Marketplace for the current published version, compute the next version from that value, update `package.json` and `package-lock.json` with `npm version <next-version> --no-git-tag-version`, then run the same compile, lint, unit-test, and package flow. If the local package version already matches the computed next version, the script skips `npm version` and continues packaging. If the Marketplace version cannot be found, the script stops before changing the local version.

The package script checks native command exit codes explicitly and stops if asset generation, compilation, lint, tests or `vsce package` fails.

Call the packaging script directly when you need one of its options.

```powershell
pwsh -NoProfile -ExecutionPolicy Bypass -File ./scripts/RebuildVsix.ps1 -Install
pwsh -NoProfile -ExecutionPolicy Bypass -File ./scripts/RebuildVsix.ps1 -SkipLint
pwsh -NoProfile -ExecutionPolicy Bypass -File ./scripts/RebuildVsix.ps1 -SkipUnitTests
pwsh -NoProfile -ExecutionPolicy Bypass -File ./scripts/RebuildVsix.ps1 -VersionBump patch
```

Use the skip flags only for local iteration. Release packages should run lint and unit tests.

## Publishing

GitHub Actions is the standard release path for `CrunchyCodes.codex-local-meter`. Visual Studio Marketplace manages the publisher, its owner roles and the extension listing. The Codex Local Meter project in the `crunchysource` Azure DevOps organisation connects to GitHub for Azure Boards work items. Marketplace releases through GitHub Actions require neither that project nor an Azure CLI sign-in.

### Release with GitHub Actions

The workflow runs `npm run package:vsix` to regenerate the icons, compile, lint, run unit tests and package a VSIX. Pull requests to `main`, pushes to `main` and manual runs with an empty `publish_version` build the downloadable `codex-local-meter-vsix` artifact only. Publishing requires a manual run from `main` with the exact version from `package.json`. [Build and publish VSIX workflow](https://github.com/ozyjay/Codex-Local-Meter/actions/workflows/marketplace.yml)

#### Prepare the version update

From the repository root on your PR branch, run one version command.

| Release | Command | Example from `0.4.1` |
| --- | --- | --- |
| Patch for fixes | `npm version patch --no-git-tag-version` | `0.4.2` |
| Minor for backwards-compatible features | `npm version minor --no-git-tag-version` | `0.5.0` |
| Major for breaking changes | `npm version major --no-git-tag-version` | `1.0.0` |

Commit the changes to `package.json` and `package-lock.json`, push the branch, and merge the PR into `main`.

#### Publish and verify

1. In GitHub, open **Actions → Build and publish VSIX → Run workflow**. Select `main` and enter the exact version now in `package.json` as `publish_version`. You can also trigger the same workflow from the repository root with the authenticated GitHub CLI. Replace `0.4.2` with the version you merged.

   ```sh
   gh workflow run marketplace.yml --ref main -f publish_version=0.4.2
   ```

2. Check that both the `build` and `publish` jobs succeed. The publish job runs `vsce publish --oidc` on the VSIX from the same run using a short-lived credential.
3. Verify the new version on the Marketplace listing. The public listing can take a few minutes to reflect a successful upload. [Marketplace listing](https://marketplace.visualstudio.com/items?itemName=CrunchyCodes.codex-local-meter)

### Trusted Publishing configuration

A Marketplace Owner can maintain this policy in [CrunchyCodes → Trusted Publishing](https://marketplace.visualstudio.com/manage/publishers/crunchycodes/trustedpublishing). The GitHub `marketplace` environment permits deployments from the `main` branch.

| Marketplace field | Value |
| --- | --- |
| Policy name | `Codex Local Meter releases` |
| Provider | GitHub Actions |
| Repository owner | `ozyjay` |
| Repository | `Codex-Local-Meter` |
| Workflow | `marketplace.yml` |
| Environment | `marketplace` |

See [Microsoft's Trusted Publishing guide](https://code.visualstudio.com/api/working-with-extensions/publishing-extension#publish-with-github-actions-and-trusted-publishing) for setup and recovery.

### Optional local publishing with Microsoft Entra ID

The `npm run publish:*` commands publish directly from your machine through the PowerShell wrapper. They are a fallback for maintainers with a Microsoft Entra identity that has publishing permission for `CrunchyCodes`. Run the commands from the repository root.

#### Install the Azure CLI

- **macOS** — Install with Homebrew using `brew install azure-cli`. Install Homebrew first if `brew` is unavailable. [Homebrew installation](https://docs.brew.sh/Installation) · [Microsoft's macOS instructions](https://learn.microsoft.com/en-us/cli/azure/install-azure-cli-macos)
- **Windows** — Install with `winget install --exact --id Microsoft.AzureCLI`. Microsoft also provides an MSI installer. [Microsoft's Windows instructions](https://learn.microsoft.com/en-us/cli/azure/install-azure-cli-windows)
- **Linux** — Follow the Azure CLI installation steps for your distribution. [Microsoft's Linux instructions](https://learn.microsoft.com/en-us/cli/azure/install-azure-cli-linux)

Open a new terminal after installation and run `az version` to confirm the CLI is available.

#### Sign in and publish

1. Sign in with the Microsoft Entra account that has permission to publish for `CrunchyCodes`. The command opens your browser on macOS. [Azure CLI sign-in guide](https://learn.microsoft.com/en-us/cli/azure/authenticate-azure-cli-interactively)

   ```powershell
   az login --allow-no-subscriptions
   ```

   If the account belongs to multiple tenants, use `--tenant <tenant-id>` to select the directory for the Entra identity you use to publish.

2. Run the publish wrapper with the right version bump:

   ```powershell
   npm run publish:patch
   ```

   Use `publish:minor` or `publish:major` instead when the change warrants it. Use `npm run publish:vsix` to publish without bumping the version.

   The wrapper builds the package, publishes the newest generated `.vsix` with `vsce publish --azure-credential`, and verifies the Marketplace item. It omits any inherited `VSCE_PAT` from the publish command so VSCE uses Entra ID. You can also query the item directly. [Microsoft's publishing guide](https://code.visualstudio.com/api/working-with-extensions/publishing-extension#publish-from-azure-pipelines-with-microsoft-entra-id)

   ```powershell
   npx vsce show CrunchyCodes.codex-local-meter
   ```

   You can also invoke the underlying publish script directly.

   ```powershell
   pwsh -NoProfile -ExecutionPolicy Bypass -File ./scripts/PublishVsix.ps1
   pwsh -NoProfile -ExecutionPolicy Bypass -File ./scripts/PublishVsix.ps1 -VersionBump patch
   pwsh -NoProfile -ExecutionPolicy Bypass -File ./scripts/PublishVsix.ps1 -VersionBump minor
   pwsh -NoProfile -ExecutionPolicy Bypass -File ./scripts/PublishVsix.ps1 -VersionBump major
   ```

   `PublishVsix.ps1` packages the current version when `-VersionBump` is omitted (or `none`), or uses the corresponding version-bump packaging flow before publishing. It publishes the newest generated `.vsix` and then verifies the Marketplace item. Pass `-Help` to display the script's usage summary.

3. Check that the expected version appears on the [Marketplace listing](https://marketplace.visualstudio.com/items?itemName=CrunchyCodes.codex-local-meter).

## Project Layout

- `src/extension.ts` activates the extension, registers commands, starts refresh timers, and wires watchers.
- `src/codexReader.ts` reads local Codex JSONL session files and extracts privacy-safe usage events.
- `src/usageCalculator.ts` aggregates usage windows and rate-limit values.
- `src/liveTelemetry.ts` reads optional live account rate limits through the local Codex App Server.
- `src/refreshScheduler.ts` debounces file watcher events and coalesces refresh requests.
- `src/statusBar.ts` formats the status bar item and tooltip.
- `src/detailsPanel.ts` renders the details webview.
- `src/diagnostics.ts` writes privacy-safe diagnostics.
- `src/settingsManager.ts` reads and clamps VS Code settings.
- `src/test/suite/` contains the unit suites and VS Code extension-host tests.

## Packaging Notes

The VSIX contains the compiled extension from `out/`, the generated icons and `README.md` for the extension details page. `.vscodeignore` excludes the test output and this development guide.
