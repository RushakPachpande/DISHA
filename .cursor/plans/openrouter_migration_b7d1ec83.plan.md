---
name: OpenRouter migration
overview: Replace the application’s sole OpenAI integration—reflection grading—with OpenRouter, using `openai/gpt-oss-20b:free` and renamed OpenRouter environment variables. Preserve the current fail-open behavior so unavailable grading sends answers to manual review.
todos:
  - id: openrouter-config
    content: Rename AI environment configuration and document OpenRouter variables
    status: completed
  - id: openrouter-client
    content: Migrate reflection grading requests and provider messages to OpenRouter
    status: completed
  - id: openrouter-deploy-verify
    content: Document VPS migration and verify the API build and remaining references
    status: completed
isProject: false
---

# Migrate AI grading to OpenRouter

## API configuration

- In [`api/src/config/env.ts`](api/src/config/env.ts), replace `OPENAI_API_KEY` / `OPENAI_MODEL` with:
  - `OPENROUTER_API_KEY` (optional; missing key keeps manual-review fallback)
  - `OPENROUTER_MODEL` defaulting to the verified model slug `openai/gpt-oss-20b:free`
- In [`api/.env.example`](api/.env.example), document both OpenRouter variables with placeholders only.

## Reflection grading client

Update [`api/src/lib/reflection-grading.ts`](api/src/lib/reflection-grading.ts):

- Send chat-completion requests to `https://openrouter.ai/api/v1/chat/completions`.
- Authenticate with `OPENROUTER_API_KEY` and select `OPENROUTER_MODEL`.
- Include OpenRouter’s optional app-identification headers using the existing student app URL and a fixed application title.
- Keep the existing JSON response format, 15-second timeout, score validation, threshold logic, and manual-review fallback.
- Rename provider-specific warning/error text from OpenAI to OpenRouter.
- Do not retain the old OpenAI variables as a fallback, so deployment cannot silently use obsolete configuration.

## Deployment and validation

- Add a dated entry to [`deploy/CHANGES.md`](deploy/CHANGES.md) instructing operators to replace `OPENAI_API_KEY` / `OPENAI_MODEL` with `OPENROUTER_API_KEY` / `OPENROUTER_MODEL=openai/gpt-oss-20b:free`, then restart the API.
- Run the API TypeScript build and lint diagnostics.
- Search runtime source and templates to ensure no OpenAI endpoint or old environment-variable references remain; historical plan documents stay unchanged.