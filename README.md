<div align="center">

![Oasis - open-model agent workspace](docs/assets/banner.svg)

### A local-first agent workspace for open models.

[Quick start](#quick-start) · [What it does](#what-you-can-do) · [Privacy](#privacy-and-security) · [Contributing](CONTRIBUTING.md)

![Python 3.10+](https://img.shields.io/badge/Python-3.10%2B-63e1f5?labelColor=112742)
![Open models](https://img.shields.io/badge/models-open%20models-8dbbff?labelColor=112742)
![Local first](https://img.shields.io/badge/local--first-human%20review-63e1f5?labelColor=112742)
[![License: MIT](https://img.shields.io/badge/license-MIT-63e1f5?labelColor=112742)](LICENSE)

</div>

---

**Oasis is an open-model agent workspace you can run locally and connect to the model runtime you choose.** Bring models served by Ollama or any OpenAI-compatible endpoint, then give them tools for chat, personal memory, document retrieval, web research, multimodal inputs, coding, and downloadable files.

Created and maintained by **[Anass Nassiri (ANASS19)](https://github.com/ANASS19)**.

**Open-source project:** Oasis is an evolving agent harness for the open-model community. Contributions that connect more runtimes and improve the provider-neutral agent experience are welcome.

## What you can do

| Area | Included |
|---|---|
| Bring your model runtime | Use Ollama's native API or compatible endpoints from LM Studio, vLLM, llama.cpp server, LocalAI, OpenRouter, and other services |
| Keep control of model choice | Point the harness at community models and compatible chat endpoints; model capabilities depend on the selected runtime and model |
| Work with media | Attach images, paste screenshots, capture a screen, and transcribe audio through a compatible transcription API |
| Inspect performance | Watch streamed token rate, time to first token, token counts, model load time, and estimated model FLOP/s |
| Stay in control | Stop a running model request, clear chat history, or start fresh by clearing browser chats and saved memories |
| Keep useful memory | Save stable preferences and facts locally; inspect, add, and delete them in the Memory panel |
| Ask about your files | Attach documents to a chat or index PDF, DOCX, and text/code files for local RAG |
| Research the web | Search public pages, fetch sources, and ask for multi-step, cited summaries |
| Create files | Generate PDF, DOCX, PPTX, XLSX, CSV, LaTeX, HTML, Markdown, plain text, or code files with download links |
| Work with code | Read and write in the Oasis workspace; request approval before a supported command runs |

## How Oasis works

```mermaid
flowchart LR
  You[You] --> Chat[Your open model and runtime]
  Chat --> Memory[Local memory]
  Chat --> RAG[Local document search]
  Chat --> Web[Public web search]
  Chat --> Files[Downloadable files]
  Chat --> Tools[Workspace tools]
  Tools --> Approval[Review command]
  Approval --> Run[Run approved command]
```

Oasis is a harness around model endpoints rather than a model itself. It includes a native Ollama adapter and a configurable OpenAI-compatible adapter for local inference servers and hosted APIs. Select **OpenAI-compatible endpoint** and enter its base URL and model ID. The API key stays in browser memory and is sent only to that endpoint; it is not saved with chat history. Use HTTPS for remote endpoints. RAG indexing and retrieval currently use Ollama embeddings; the chat model and runtime can be different.

## Quick start

### Requirements

- Python 3.10 or later
- Windows 10/11 with PowerShell for the included setup scripts, or Python on Linux/macOS for manual setup
- A model runtime: Ollama is optional for the compatible-endpoint path, and required for the native Ollama adapter and current RAG embeddings
- At least one chat model served by your selected runtime
- MiKTeX, TinyTeX, or another `xelatex`/`pdflatex` compiler to turn LaTeX source into PDF

### Install and run

```powershell
git clone https://github.com/ANASS19/Oasis.git
cd Oasis
Set-ExecutionPolicy -Scope Process Bypass
.\setup.ps1
.\start.ps1
```

On Linux or macOS, create a Python environment, install dependencies, and run the local server:

```bash
git clone https://github.com/ANASS19/Oasis.git
cd Oasis
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python server.py
```

For Ollama's native adapter and local RAG, also install Ollama and run `ollama pull qwen3-embedding:8b`. To use another compatible runtime, enter its API base URL and model ID in Oasis instead.

Oasis opens at <http://127.0.0.1:8765>. Keep the PowerShell window open while you use the app. Choose your chat model in **Model** and your embedding model in **Knowledge Base**. Index documents there to ask questions grounded in your own files.

To stop the server, focus its PowerShell window and press `Ctrl+C`. Your model runtime remains available.

## Use Oasis

### Chat, context, and memory

Start a conversation, select a provider, thinking setting, and context size in the sidebar. Chat history stays in the browser and keeps the latest eight conversations. For a stable fact or preference to carry into later chats, say **“Remember that …”** or add it in the **Memory** panel. Memory is stored in the local SQLite database and can be reviewed or removed there. Attach images to vision-capable models, paste an image into the composer, or use the screenshot button to select a screen/window/tab. Audio uploads are transcribed using the configured compatible transcription endpoint and model; set that model ID in the provider settings.

Use **Stop** while a model is generating to interrupt its active response. **Start fresh** clears chat history saved in this browser and all Oasis memories after confirmation; it leaves indexed knowledge documents and generated workspace files intact.

While a model responds, the performance strip shows a live token-rate estimate. Ollama’s final token counts and model-load/evaluation timings replace the estimates when available. Compatible APIs report usage when their stream includes it; otherwise Oasis labels token counts as estimates. The TFLOP/s figure estimates dense-equivalent model computation from parameter count and output rate. It does not measure GPU capacity or hardware utilization, and can overstate active work for mixture-of-experts models.

### Create files

Ask for the format you need, for example:

> Draft a motivation letter using the attached CV and job description. Ask me for missing details, then save it as DOCX and PDF.

Generated files appear in **Workspace Files** and as links in chat. PDF and DOCX use simple layouts; inspect final documents before sending. Legacy `.doc` files are not supported. Oasis can write `.tex`; compiling it to PDF requires a LaTeX installation.

### Search and deep research

Ask Oasis to search the public web, read source pages, compare what they say, and summarize the findings with links. The current search uses Bing's public RSS endpoint, which is intended for personal, non-commercial use.

### Code and command approval

The model can read and write files under `workspace/`. When it requests a supported command, Oasis shows the program, arguments, and working directory. Review the command and code before approving or declining. Commands run without a shell and time out after three minutes. LaTeX compilation disables shell escape.

Command approval is not an operating-system sandbox: approved Python, Node, npm, or Git commands run with your Windows account permissions. Run only code you trust.

## Privacy and security

- The server binds to `127.0.0.1` and has no authentication. Do not expose it to a public or shared network.
- Chat history is stored in this browser. Saved memories and the RAG index are stored in the local SQLite database; generated files stay in `workspace/`.
- Requests go to the configured model endpoint. A remote `OLLAMA_URL` sends prompts, attachments, and retrieved text to that Ollama endpoint. Selecting a compatible API endpoint sends conversation content and supported media there.
- Web searches send query text to Bing. Fetching a page contacts that site, and retrieved web text is sent to the selected model provider.
- File tools are restricted to `workspace/`. Approved command execution is not isolated from your Windows account.
- The app does not OCR scanned PDFs or index image/audio content. Audio transcription requires a compatible transcription API. Generated content and research summaries can be wrong; review them before use.

## Development

- `server.py` serves the UI, adapts model endpoints, runs the agent loop, indexes documents, and handles file tools.
- `index.html`, `style.css`, and `app.js` provide the browser interface.
- `setup.ps1` creates `.venv` and installs the packages listed in `requirements.txt`.
- `workspace/`, `.venv/`, local memory/RAG databases, and secrets are excluded from Git.

Run the local checks with Python compilation, JavaScript syntax validation, and provider adapter tests:

```powershell
.\.venv\Scripts\python.exe -m py_compile server.py
node --check app.js
python -m unittest discover -s tests -v
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for development and contribution guidance.

## License

Licensed under the [MIT License](LICENSE).
