# bfl-cli

Command line tool for the [Black Forest Labs](https://bfl.ai) API. Generate and edit images and videos with every current FLUX model, check tasks, download results and manage credits and finetunes, from your terminal or from scripts.

Built on [`@conducolabs/bfl-js`](https://github.com/conducolabs/bfl-js).

## Contents

- [Installation](#installation)
- [Authentication](#authentication)
- [Quick start](#quick-start)
- [Commands](#commands)
  - [generate](#generate)
  - [status](#status)
  - [models](#models)
  - [credits](#credits)
  - [finetunes](#finetunes)
- [Input files and parameters](#input-files-and-parameters)
- [Videos](#videos)
- [Scripting](#scripting)
- [Global options and environment variables](#global-options-and-environment-variables)
- [Migrating from 1.x](#migrating-from-1x)
- [Development](#development)

## Installation

```bash
npm install --global @conducolabs/bfl-cli
bfl-cli --help
```

Or run it without installing:

```bash
npx @conducolabs/bfl-cli --help
```

Requires Node.js 20 or newer.

## Authentication

Create an API key at [dashboard.bfl.ai](https://dashboard.bfl.ai), add credits and export the key:

```bash
export BFL_API_KEY="bfl_..."
```

`--api-key` works too, but the key then ends up in your shell history and in the process list, so the environment variable is the better choice.

## Quick start

```bash
# Text to image, saved as <task-id>.jpg in the current directory
bfl-cli generate -m flux-2-pro -p "A lighthouse on a cliff at dusk, cinematic light"

# Choose size, output directory and file name
bfl-cli generate -m flux-2-pro -p "Isometric tiny bakery" --width 1024 --height 1024 -o images --filename bakery

# Edit a photo
bfl-cli generate -m flux-2-pro -p "Make the sky stormy" -i photo.jpg

# List all models
bfl-cli models
```

During generation the CLI shows the task status (`Pending`, `Generating`, …) and then prints the path of every saved file.

## Commands

### generate

Submits a task, waits for the result and downloads it. Alias: `gen`.

```bash
bfl-cli generate -m <model> [options]
```

| Option | Description |
| --- | --- |
| `-m, --model <model>` | Model or tool (required), see [`bfl-cli models`](#models). |
| `-p, --prompt <text>` | Prompt or edit instruction. |
| `-i, --input <file\|url>` | Input image or video. Repeat it for several inputs. Local files are uploaded as base64, URLs are passed through. |
| `--width <px>`, `--height <px>` | Output size. |
| `--aspect-ratio <ratio>` | For example `16:9`. |
| `--seed <n>` | Seed for reproducible results. |
| `--output-format <fmt>` | `jpeg`, `png` or `webp` (depends on the model). |
| `--safety-tolerance <n>` | Moderation tolerance, `0` is strictest. |
| `--finetune-id <id>` | Finetune or LoRA for the `*-finetuned` models: your own name or `<org-id>/<name>` for shared ones. |
| `--finetune-strength <0-2>` | How strongly the finetune is applied. |
| `--param <key=value>` | Any other request parameter. Repeatable. See [below](#input-files-and-parameters). |
| `-c, --config <file>` | JSON file with request parameters. |
| `-o, --output <dir>` | Directory for the result files (default: current directory). |
| `--filename <name>` | Base name of the result files (default: task id). |
| `--overwrite` | Overwrite existing files. Without it, `-1`, `-2`, … is appended. |
| `--no-wait` | Only submit and print the task id. |
| `--no-download` | Wait, then print the result URL instead of downloading it. |
| `--webhook-url <url>` | Let BFL send the result to a webhook (implies `--no-wait`). |
| `--webhook-secret <secret>` | Secret that BFL sends back in the `X-Webhook-Secret` header. |
| `--timeout <seconds>` | How long to wait for the result (default: 900). |

Examples:

```bash
bfl-cli generate -m flux-2-klein-4b -p "A red cube" --width 512 --height 512 --output-format png
bfl-cli generate -m flux-3.1-image -p "Concert poster, bold type" --param resolution=4k --param mode=quality
bfl-cli generate -m flux-pro-1.1-ultra -p "Alpine lake at sunrise" --aspect-ratio 21:9 --param raw=true
bfl-cli generate -m flux-kontext-pro -p "Turn this into a watercolor" -i portrait.png
bfl-cli generate -m flux-pro-1.0-fill -p "A red front door" -i house.png -i mask.png
bfl-cli generate -m flux-tools/erase-v1 -i street.jpg -i person-mask.png
bfl-cli generate -m flux-tools/vto-v2 -p "Studio photo" -i person.jpg -i dress.png
bfl-cli generate -m flux-2-klein-9b-kv-finetuned --finetune-id my-portrait-lora -p "A portrait of ohwx in a sunlit studio"
```

### status

Shows the state of a task, for example one submitted with `--no-wait`.

```bash
bfl-cli status <task-id> [--wait] [--download] [-o <dir>]
```

| Option | Description |
| --- | --- |
| `--polling-url <url>` | Polling URL returned at submission (recommended when you have it). |
| `-w, --wait` | Wait until the task has finished. |
| `--timeout <seconds>` | How long to wait (default: 900). |
| `-d, --download` | Download the result files once the task is ready. |
| `-o, --output <dir>`, `--filename <name>`, `--overwrite` | As for `generate`. |

```bash
ID=$(bfl-cli generate -m flux-2-pro -p "A lighthouse" --no-wait)
bfl-cli status "$ID" --wait --download -o images
```

The output shows the status, progress, cost, moderation reasons or error details and the result URLs.

### models

Lists all supported models and tools, grouped by family, including which request fields `--input` fills. Beta endpoints and models that need `--finetune-id` are marked.

```bash
bfl-cli models            # all
bfl-cli models --image    # image models only
bfl-cli models --video    # video models only
bfl-cli --json models     # with full metadata
```

| Family | Models |
| --- | --- |
| FLUX.2 | `flux-2-pro`, `flux-2-pro-preview`, `flux-2-max`, `flux-2-flex`, `flux-2-klein-4b`, `flux-2-klein-9b`, `flux-2-klein-9b-preview` |
| FLUX.2 [klein] with LoRA (beta) | `flux-2-klein-4b-finetuned`, `flux-2-klein-9b-finetuned`, `flux-2-klein-9b-kv-finetuned`, `flux-2-klein-9b-kv-bf16-finetuned`, `flux-2-klein-base-4b-finetuned`, `flux-2-klein-base-9b-finetuned` |
| FLUX 3 | `flux-3-image`, `flux-3-image-klein`, `flux-3.1-image`, `flux-3-video`, `flux-3.1-video` |
| FLUX.1 Kontext | `flux-kontext-pro`, `flux-kontext-max` |
| FLUX1.1 / FLUX.1 | `flux-pro-1.1`, `flux-pro-1.1-ultra`, `flux-pro-1.1-ultra-finetuned`, `flux-dev`, `flux-pro-1.0-fill`, `flux-pro-1.0-expand` |
| FLUX Tools | `flux-tools/erase-v1`, `flux-tools/deblur-v1`, `flux-tools/outpainting-v1`, `flux-tools/vto-v1`, `flux-tools/vto-v2`, `flux-tools/video-edit-v1`, `flux-tools/video-upscale-v1` |

### credits

```bash
bfl-cli credits
# 1977.37 credits
```

### finetunes

**FLUX.2 [klein] LoRAs (public beta):** train a LoRA against a FLUX.2 [klein] Base model (for example with [AI-Toolkit](https://github.com/ostris/ai-toolkit), see the [training guide](https://docs.bfl.ai/flux_2/flux2_klein_training)), upload the `.safetensors` file in the [Dashboard](https://dashboard.bfl.ai) under **Customization → Finetunes** and use the name you chose as `--finetune-id`. Pick the endpoint that matches the base model and precision you selected during the upload:

| Model | Base model | Precision |
| --- | --- | --- |
| `flux-2-klein-4b-finetuned` | FLUX.2 [klein] 4B | FP8 |
| `flux-2-klein-9b-finetuned` | FLUX.2 [klein] 9B | FP8 |
| `flux-2-klein-9b-kv-finetuned` | FLUX.2 [klein] 9B (KV-cached) | FP8 |
| `flux-2-klein-9b-kv-bf16-finetuned` | FLUX.2 [klein] 9B (KV-cached) | BF16 |
| `flux-2-klein-base-4b-finetuned` | FLUX.2 [klein] Base 4B | FP8 |
| `flux-2-klein-base-9b-finetuned` | FLUX.2 [klein] Base 9B | FP8 |

```bash
bfl-cli generate -m flux-2-klein-9b-kv-finetuned --finetune-id my-portrait-lora --finetune-strength 0.9 \
  -p "A portrait of ohwx in a sunlit studio" --width 1024 --height 1024

# A LoRA shared with your organization
bfl-cli generate -m flux-2-klein-4b-finetuned --finetune-id <owner-org-id>/their-lora -p "..."

# Base variants also take guidance and steps
bfl-cli generate -m flux-2-klein-base-9b-finetuned --finetune-id my-style --param guidance=4 --param steps=40 -p "..."
```

Include the trigger phrase of your LoRA in the prompt. Only one LoRA can be used per request.

**Finetunes of the former Finetuning API:** BFL retired training through the API in October 2025. Existing finetunes keep working with `flux-pro-1.1-ultra-finetuned`:

```bash
bfl-cli generate -m flux-pro-1.1-ultra-finetuned --finetune-id my-finetune -p "TOK on a mountain top"
```

**Managing finetunes:**

```bash
bfl-cli finetunes list
bfl-cli finetunes show <finetune-id>
bfl-cli finetunes delete <finetune-id> --yes   # --yes is required, deletion cannot be undone
```

Uploading and sharing LoRAs is done in the Dashboard.

## Input files and parameters

**`-i, --input`** maps files or URLs onto the media fields of the selected model, in order:

| Model | `-i` fills |
| --- | --- |
| FLUX.2, Kontext | `input_image`, `input_image_2`, … (FLUX.2 up to 8, klein and Kontext up to 4) |
| FLUX 3 / 3.1 Image | `images` (up to 10) |
| FLUX 3 Video | `keyframes` (up to 10, sets `mode` to `i2v`) |
| FLUX 3.1 Video | `start_frame` |
| FLUX1.1 [pro], Ultra, [dev] | `image_prompt` |
| Fill, Erase | `image`, `mask` |
| Expand, Deblur | `image` |
| Outpainting | `input_image` |
| Virtual Try-On | `person`, `garment` |
| Video Edit | `video` |
| Video Upscale | `input_video` |

`bfl-cli models` shows this mapping for every model. Local files can be up to 50 MB. For larger files, pass a URL.

**`--param key=value`** sets any request parameter, so every option of the [API reference](https://docs.bfl.ai) is available:

- Values are parsed as JSON when possible: `--param steps=30`, `--param raw=true`, `--param 'references=[{"type":"image","url":"https://…"}]'`.
- Everything else is taken as text: `--param aspect_ratio=16:9`. Use JSON quotes to force text: `--param 'seed="42"'`.
- `@` loads a local file as base64: `--param mask=@mask.png`.

**`-c, --config file.json`** loads parameters from a JSON object. Later sources win: config file → options like `--width` → `--param` → `--input`.

```json
{
  "width": 1440,
  "height": 816,
  "output_format": "png",
  "safety_tolerance": 2
}
```

```bash
bfl-cli generate -m flux-2-pro -c defaults.json -p "A lighthouse"
```

## Videos

Video generation takes several minutes. The default timeout is 15 minutes; increase it with `--timeout`.

```bash
# Text to video with synchronized audio
bfl-cli generate -m flux-3-video -p "Waves rolling onto a beach at sunrise" --param duration=8 --param resolution=fhd --timeout 1800

# Image to video (keyframes)
bfl-cli generate -m flux-3-video -p "The camera slowly pushes in" -i start.png

# FLUX 3.1 Video with a start frame
bfl-cli generate -m flux-3.1-video -p "A paper boat drifting down a stream" -i start.png

# Draft first, then render in full quality from the draft bundle
bfl-cli generate -m flux-3-video -p "A fox in the snow" --param draft=true --filename fox
bfl-cli generate -m flux-3-video --param mode=draft_enhance --param draft_cache=@fox.draft.bin

# Edit or upscale a clip
bfl-cli generate -m flux-tools/video-edit-v1 -p "Remove the orange bucket" -i clip.mp4
bfl-cli generate -m flux-tools/video-upscale-v1 -i clip.mp4 --param upscale_factor=2
```

## Scripting

- **Output streams:** results (file paths, URLs, task ids) go to stdout, progress and messages to stderr. `-q` hides the messages.
- **JSON:** `--json` prints a machine-readable result to stdout, for example `{ "id", "status", "cost", "files", "result" }`.
- **Exit codes:**

  | Code | Meaning |
  | --- | --- |
  | `0` | Success |
  | `1` | API, network or file error |
  | `2` | Invalid usage (unknown model, missing prompt, bad option, missing API key) |
  | `3` | Task failed or was blocked by content moderation |
  | `4` | Timeout while waiting for the result |

```bash
bfl-cli --json generate -m flux-2-pro -p "A lighthouse" -o out | jq -r '.files[0]'

while read -r prompt; do
  bfl-cli -q generate -m flux-2-klein-9b -p "$prompt" -o batch || echo "failed: $prompt" >&2
done < prompts.txt
```

## Global options and environment variables

| Option | Environment variable | Description |
| --- | --- | --- |
| `--api-key <key>` | `BFL_API_KEY` | API key. |
| `--region <region>` | `BFL_REGION` | `global` (default), `eu` or `us`. |
| `--base-url <url>` | `BFL_BASE_URL` | Custom API base URL, for example a proxy. |
| `--json` | | Machine-readable output. |
| `-q, --quiet` | | Hide progress and messages. |
| `--no-color` | `NO_COLOR` | Disable colors (`FORCE_COLOR=1` forces them). |

Behind an HTTP proxy, run Node.js with `NODE_USE_ENV_PROXY=1` (Node.js 22.21+ / 24.5+) so that `HTTPS_PROXY` is honoured:

```bash
NODE_USE_ENV_PROXY=1 bfl-cli credits
```

## Migrating from 1.x

| 1.x | 2.x |
| --- | --- |
| `npx @conducolabs/bfl-cli generate-image --apiKey … --prompt … --output …` | `bfl-cli generate -m <model> -p … -o …` with `BFL_API_KEY` |
| Interactive model and tool selection | `-m <model>`, see `bfl-cli models` |
| `--model "flux-pro 1.1" --tool ultra` | `-m flux-pro-1.1-ultra` |
| `--tool fill --image … --mask …` | `-m flux-pro-1.0-fill -i image.png -i mask.png` |
| `--tool canny` / `--tool depth` | removed (endpoints no longer exist), use FLUX.2 or Kontext with `-i` |
| `--model "flux-pro 1.1" --tool ultra --finetune <id>` | `-m flux-pro-1.1-ultra-finetuned --finetune-id <id>` |
| `--model flux-pro --finetune <id>` | removed (endpoint no longer exists); for your own LoRAs use the FLUX.2 [klein] `-finetuned` models |
| `--configurationFile config.json` | `-c config.json` |
| `init-finetune`, `generate-finetune` | removed: BFL retired training through the API. Train LoRAs yourself and upload them in the Dashboard. |

## Development

```bash
npm install
npm run typecheck
npm test                # all tests run against a mocked API
npm run test:coverage
npm run build
node dist/index.js --help
```

## License

MIT © conduco labs
