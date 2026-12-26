# Presentation Buddy

[中文优化报告与复测方法](docs/studio-optimization.md)

Presentation Buddy is a Next.js + Mastra application for turning a presentation brief into a browser-ready HTML slide deck. The main flow is:

1. **Brief**: describe the audience and goal, choose any of 47 styles or let the assistant recommend one, and optionally upload materials.
2. **Outline review**: edit slide titles, messages and key points, reorder slides, or exclude and restore pages locally. The studio retains at least three slides. Confirm the outline to submit those changes.
3. **HTML deck generation**: after approval, a generation agent creates a standalone HTML deck. Present it full-screen or download the original. Follow-up requests use the approved version. On phones, switch between the chat and preview tabs.

Use **全部风格** on the home screen to browse the full collection. Click a cover to preview it and **选用** to choose it. You can search by name or keyword, filter by category and tone, and save favorites in this browser. After submitting a brief, the library puts three recommendations first and keeps every style available. Choose **换一种视觉风格** to change a finished deck and **返回文稿** to leave without applying a change.

## Local development

Use Node.js 22.13+ (tested with Node 24) and pnpm 11.25.0. Install the pinned dependencies first.

```bash
pnpm install --frozen-lockfile
```

Run the Next.js web application:

```bash
pnpm dev
```

Open <http://localhost:3000> to use the presentation studio. Style browsing works without credentials. Set a model API key before sending requests.

Run `pnpm check` for ESLint, TypeScript and offline tests. Run `pnpm build` to verify a production build. The two paid smoke tests and two optional performance benchmarks are opt-in.

If you want to run or inspect Mastra workflows directly, start the Mastra development server in a separate terminal:

```bash
pnpm mastra
```

## Environment variables and model provider

Create a `.env.local` file in the repository root. Presentation agents use the shared provider helper in `src/utils/model-provider.ts`, so the model provider can be selected without code changes.

```bash
# Optional. Defaults to openrouter. Supported values: openrouter, openai, google,
# openai-compatible, grsai, and grsaiapi. Individual agents can override this with
# PRESENTATION_OUTLINE_PROVIDER or PRESENTATION_HTML_PROVIDER.
MODEL_PROVIDER=openrouter

# Required by the selected provider. You can use MODEL_API_KEY for any provider,
# or provider-specific keys such as OPENROUTER_API_KEY, OPENAI_API_KEY,
# GOOGLE_GENERATIVE_AI_API_KEY, or GOOGLE_API_KEY.
MODEL_API_KEY=your-provider-api-key

# Optional. Useful for OpenAI-compatible providers or proxies. Provider-specific
# alternatives such as OPENROUTER_BASE_URL, OPENAI_BASE_URL, and
# GOOGLE_GENERATIVE_AI_BASE_URL are also supported.
MODEL_BASE_URL=https://your-provider-base-url.example/v1

# Optional. Defaults to google/gemini-3-flash-preview.
PRESENTATION_BRIEF_MODEL=google/gemini-3-flash-preview
PRESENTATION_BRIEF_PROVIDER=openrouter
PRESENTATION_OUTLINE_MODEL=google/gemini-3-flash-preview
PRESENTATION_OUTLINE_PROVIDER=openrouter

# Optional. Defaults to google/gemini-3-flash-preview.
PRESENTATION_HTML_MODEL=google/gemini-3-flash-preview
PRESENTATION_HTML_PROVIDER=openrouter

# Optional. Maximum output budget for full-deck HTML generation. Defaults to 32768.
PRESENTATION_HTML_MAX_OUTPUT_TOKENS=32768

# Optional. Enable only if storing model inputs and outputs is acceptable.
MASTRA_TRACING=0

# Optional. Use a dedicated Mastra model/provider for frontend-slides generation.
# When omitted, PRESENTATION_HTML_MODEL / PRESENTATION_HTML_PROVIDER are used.
FRONTEND_SLIDES_MASTRA_MODEL=google/gemini-3-flash-preview
FRONTEND_SLIDES_MASTRA_PROVIDER=openrouter
```

`grsai` and `grsaiapi` are aliases for `openai-compatible`. Set `MODEL_PROVIDER=grsaiapi`, `MODEL_BASE_URL` to your service's OpenAI-compatible base URL, and `MODEL_API_KEY` to your service key. Use model IDs supported by your service. If an agent-specific provider is set, update it to `grsaiapi` as well or remove it to inherit `MODEL_PROVIDER`. Set each model ID to one supported by your gateway. The brief agent defaults to `google/gemini-3-flash-preview` for OpenRouter and retains `gemini-3.5-flash` for other providers.

For Grsai, use `MODEL_BASE_URL=https://grsaiapi.com/v1` (or `https://grsai.dakka.com.cn/v1`). A host-only URL is normalized to `/v1` for these aliases. Compatible providers use schema instructions in the system prompt with local output validation instead of requiring native JSON Schema support. If the conversation stream fails or returns no structured object, it retries once using non-streaming JSON generation.

Model values may be raw provider model IDs such as `google/gemini-3-flash-preview`. Only prefixes matching the selected provider are stripped; OpenRouter vendor prefixes and OpenAI-compatible model IDs are preserved.

The presentation workflow always generates the final deck through the Mastra `frontendSlidesComposerAgent` with the full `frontend-slides` skill context. Output must be a complete document with exactly the approved slide count. If the first attempt fails or is incomplete, the same frontend-slides agent performs one full regeneration; the workflow never switches to another HTML generator.

## Main directories and files

- `src/app/api/analyze/route.ts`: Next.js API route that accepts presentation chat/workflow requests, validates user input, starts or resumes the presentation workflow, and streams workflow events back to the client.
- `src/mastra/workflows/`: Mastra workflow definitions. The presentation workflow handles the brief → outline review → HTML generation sequence.
- `src/mastra/agents/frontend-slides-composer-agent.ts`: The only agent used to generate final presentation HTML.
- `src/services/frontend-slides/`: Loads the complete `.claude/skills/frontend-slides` contract, builds generation prompts, and validates fixed-stage output.
- `src/utils/outline-to-slides-mapper.ts`: Converts approved presentation outlines into structured frontend-slides input.
- `src/components/presentation-studio/`: React components for the presentation creation UI, including the brief form, outline review panel, processing view, and HTML preview.

## Generated slide output

New files go to `generated-slides/` at the project root. All deployments return `/api/preview/<file-name>.html`. The API streams the file with a sandbox policy and no-store headers. **Anyone with the URL can read the deck.** Keep URLs confidential and protect the route with your own authentication for sensitive content. Existing static links under `public/generated-slides/` are still served with restrictive headers.

The studio uses an isolated iframe with scripts enabled for navigation. Persistent browser storage and arbitrary remote resources are unavailable in previews. Downloading preserves the original HTML, including scripts. Inspect untrusted content before opening it outside the sandbox.

Set an absolute path outside `public/` to use persistent storage.

```bash
GENERATED_SLIDES_DIR=/data/generated-slides
```

For Zeabur, mount a persistent volume such as `/data`, then set `GENERATED_SLIDES_DIR=/data/generated-slides`. Without a volume, generated files can be lost after redeploys or restarts.

On Vercel the stream has a 285-second deadline to leave room for cleanup. By default, the app writes generated decks to `/tmp/generated-slides` and exports `maxDuration = 300` on the analyze route. This is only suitable for short-lived previews; files in `/tmp` are not durable and may disappear after function restarts. For durable production history on serverless platforms, use object storage such as S3, R2, or GCS.

## Uploaded source materials

Use **上传资料** beside the chat input, drag files onto the chat panel, or paste an image. Markdown (`.md`, `.markdown`), PDF (including scanned documents), PNG, JPEG, and WebP are supported. Each presentation accepts up to 5 files with a combined size of 10 MiB; Markdown files are limited to 1 MiB. Files can be sent without a text message.

Files are sent by the server directly to the material-understanding model. There is no local PDF text extraction or OCR. Markdown is passed verbatim as text; PDFs and images are passed as original inline binary data. A successful reading is validated and reused during chat, outline review, generation, and revisions. Uploaded images can be included in the deck; the server embeds their resized WebP data into exported HTML.

The initial adapter targets the Grsai **Gemini-format** endpoint, separately from the existing chat-completions configuration:

```bash
# Optional: defaults to gemini-3.8-flash
SOURCE_ANALYSIS_MODEL=gemini-3.8-flash
# Optional: defaults to MODEL_BASE_URL; /v1 is replaced by the Gemini endpoint
SOURCE_ANALYSIS_BASE_URL=https://grsaiapi.com
# Optional: defaults to MODEL_API_KEY; keep this on the server
SOURCE_ANALYSIS_API_KEY=...
# Optional: private directory on the single application server
MATERIALS_DIR=/data/private-materials
```

Use a model/gateway that accepts PDF and image `inlineData` at `/v1beta/models/{model}:generateContent`. Other OpenAI-compatible providers are not automatically compatible with this material adapter. If the gateway rejects a file, the app reports the error without falling back to OCR or silently omitting it.

Original files and extracted material records live outside `public/`, defaulting to the OS temporary directory, and expire after 24 hours. Cleanup runs at most once per minute when new files are uploaded; expiry is checked on reads. Small workflow ownership records remain to reject expired or unauthorized resumes. An HttpOnly session cookie restricts material access. “重新开始” clears the current material associations; it does not recover previous decks. This implementation targets local development or one Node server/container, not Vercel or multiple replicas. The reverse proxy must permit multipart bodies slightly larger than 10 MiB and stream responses for up to 180 seconds.

Optional provider checks use synthetic fixtures and incur model usage:

```bash
RUN_MATERIAL_MODEL_SMOKE=1 npx vitest run src/services/materials/model-smoke.test.ts
RUN_MATERIAL_DECK_SMOKE=1 npx vitest run src/services/materials/model-smoke.test.ts
```

The first checks Markdown, images, text PDF, and scanned PDF; the second checks upload → model reading → outline approval → HTML with embedded images. These checks are skipped by default.

## Deployment boundaries

The Mastra workflow store and the proposal and version indexes are process-local. Keep start and resume requests on the same Node process. The version index retains metadata for up to 10,000 decks. On eviction or restart it loses the optimistic lock. Proposals expire after 24 hours. Synchronize these stores before scaling to multiple replicas. Set authentication and usage quotas at the gateway before exposing paid model routes to the public.

Consumers of `/api/analyze` should read `data-presentationOutline` and `data-presentationHtml` for results. The lightweight `data-workflow` snapshot carries status, run identity and the suspended outline only. Progress events with the same ID replace their predecessors.
