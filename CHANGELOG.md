# Changelog

All notable changes to this project are documented in this file. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## [2.0.0] - 2026-12-09

Complete rewrite on top of `@conducolabs/bfl-js` 2.0 and the current Black Forest Labs API. See the [migration guide](README.md#migrating-from-1x).

### Added

- `generate` (alias `gen`) for all 33 current image and video endpoints, including FLUX.2, FLUX 3 / 3.1, Kontext, the FLUX Tools and video generation, editing and upscaling.
- FLUX.2 [klein] LoRA endpoints (public beta) with `--finetune-id` and `--finetune-strength`, for LoRAs uploaded in the BFL Dashboard. Beta models print a notice and are marked in `models`.
- `-i, --input` to pass input images and videos as local files or URLs, mapped onto the right request fields per model.
- `--param key=value` (with JSON values and `@file`) and `-c, --config` to set any request parameter.
- `--no-wait`, `--no-download`, `--webhook-url` / `--webhook-secret`, `--timeout`, `--filename` and `--overwrite`.
- `status <task-id>` to check, wait for and download tasks.
- `models` to list all models with their input fields, `credits` to show the balance.
- `finetunes list | show | delete` (delete requires `--yes`).
- `--json` output, `--quiet`, `--no-color` / `NO_COLOR` / `FORCE_COLOR`.
- Regions via `--region` / `BFL_REGION` (`global`, `eu`, `us`) and a custom `--base-url` / `BFL_BASE_URL`.
- Documented exit codes: 0 success, 1 API/network error, 2 invalid usage, 3 task failed or moderated, 4 timeout.
- Test suite with more than 120 tests and coverage thresholds, and a CI workflow.

### Changed

- **Breaking:** the executable is called `bfl-cli`; commands and options were redesigned (`generate-image` → `generate`, `--apiKey` → `BFL_API_KEY`, `--configurationFile` → `--config`, model and tool selection via `-m`).
- **Breaking:** the API key is read from `BFL_API_KEY`. `--api-key` still works but prints a warning.
- **Breaking:** requires Node.js 20 or newer.
- No interactive prompts: every command can run unattended in scripts and CI.
- Existing files are no longer overwritten; a numeric suffix is added unless `--overwrite` is given.

### Removed

- **Breaking:** `init-finetune` and `generate-finetune`, because BFL retired finetune training through the API in October 2025. LoRAs are now trained outside the API and uploaded in the Dashboard.
- **Breaking:** the canny and depth tools and the FLUX.1 [pro] model, because these endpoints no longer exist.
- Dependencies on axios, archiver, chalk, cli-progress, inquirer and stream-buffers. Only commander and the SDK remain.

### Fixed

- `--tool`, `--mask`, `--image`, `--controlImage` and `--preprocessedImage` were ignored; local files are now always read from the given path.
- A missing output directory was created, but the command then stopped without generating anything.
- Failed or moderated tasks were polled forever; they now end with a clear message and exit code 3.
- Errors ended with exit code 0; failures now return a non-zero exit code.
- Progress showed `NaN` when the API did not report progress.
- Piping the output into commands such as `head` no longer crashes with `EPIPE`.

### Security

- Removed axios 1.7.9 and its vulnerable dependency tree, as well as `tmp` and `lodash` through inquirer, all affected by published advisories.
- The API key is no longer required on the command line, where it was visible in the shell history and process list.
- Finetune uploads, which zipped the training directory including hidden files such as `.env`, are gone.
- Output file names derived from task ids are sanitized.

## [1.0.8] - 2025-01-21

- Select an existing finetune for image generation.

## [1.0.0] - 2025-01-18

- First release with image generation, finetune initialization and finetune training.
