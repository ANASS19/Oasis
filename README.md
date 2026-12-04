<div align="center">

![Oasis - local AI workspace](docs/assets/banner.svg)

### Your models. Your files. Your local workspace.

[Quick start](#quick-start) · [What it does](#what-you-can-do) · [Privacy](#privacy-and-security) · [Contributing](CONTRIBUTING.md)

![Python 3.10+](https://img.shields.io/badge/Python-3.10%2B-63e1f5?labelColor=112742)
![Ollama](https://img.shields.io/badge/models-Ollama-8dbbff?labelColor=112742)
![Local first](https://img.shields.io/badge/local--first-human%20review-63e1f5?labelColor=112742)
[![License: MIT](https://img.shields.io/badge/license-MIT-63e1f5?labelColor=112742)](LICENSE)

</div>

---

**Oasis is a local-first AI workspace for Ollama and OpenAI-compatible APIs.** Chat with models from different environments, remember personal preferences across conversations, search your documents, research the web, create downloadable files, and work with code from one browser interface.

Created and maintained by **[Anass Nassiri (ANASS19)](https://github.com/ANASS19)**.

**Development preview:** Oasis is an evolving personal project. Local smoke checks cover the main chat, RAG, web, memory, file-generation, and command-approval paths. Review outputs and commands before using them.

## What you can do

| Area | Included |
|---|---|
| Chat with local models | Discover Ollama models and select chat models separately from embedding models |
| Connect API providers | Use OpenAI-compatible endpoints such as OpenAI, OpenRouter, LM Studio, vLLM, or compatible gateways |
| Work with media | Attach images, paste screenshots, capture a screen, and transcribe audio through a compatible transcription API |
| Keep useful memory | Save stable preferences and facts locally; inspect, add, and delete them in the Memory panel |
| Ask about your files | Attach documents to a chat or index PDF, DOCX, and text/code files for local RAG |
| Research the web | Search public pages, fetch sources, and ask for multi-step, cited summaries |
| Create files | Generate PDF, DOCX, PPTX, XLSX, CSV, LaTeX, HTML, Markdown, plain text, or code files with download links |
| Work with code | Read and write in the Oasis workspace; request approval before a supported command runs |

## How Oasis works

```mermaid
flowchart LR
  You[You] --> Chat[Ollama or compatible API model]
  Chat --> Memory[Local memory]
  Chat --> RAG[Local document search]
  Chat --> Web[Public web search]
  Chat --> Files[Downloadable files]
  Chat --> Tools[Workspace tools]
  Tools --> Approval[Review command]
  Approval --> Run[Run approved command]
```

Ollama is the default provider. Choose **OpenAI-compatible API** to enter a base URL and model ID for a hosted API or a local server such as LM Studio or vLLM. The API key remains in browser memory and is sent only to that endpoint; it is not saved with chat history. Use HTTPS for remote endpoints. Ollama separates embedding-only models from chat models. The recommended multilingual embedding option is `qwen3-embedding:8b`; smaller models such as `qwen3-embedding:0.6b` use less memory. RAG indexing and retrieval currently use Ollama embeddings.

## Quick start

### Requirements

- Windows 10/11
- Python 3.10 or later
- Ollama for Windows, running locally
- At least one Ollama chat model
- An Ollama embedding model for document RAG
- MiKTeX, TinyTeX, or another `xelatex`/`pdflatex` compiler to turn LaTeX source into PDF

### Install and run

```powershell
git clone https://github.com/ANASS19/Oasis.git
cd Oasis
ollama pull qwen3-embedding:8b
Set-ExecutionPolicy -Scope Process Bypass
.\setup.ps1
.\start.ps1
```

Oasis opens at <http://127.0.0.1:8765>. Keep the PowerShell window open while you use the app. Choose your chat model in **Model** and your embedding model in **Knowledge Base**. Index documents there to ask questions grounded in your own files.

To stop the server, focus its PowerShell window and press `Ctrl+C`. Ollama remains available.

## Use Oasis

### Chat, context, and memory

Start a conversation, select a provider, thinking setting, and context size in the sidebar. Chat history stays in the browser and keeps the latest eight conversations. For a stable fact or preference to carry into later chats, say **“Remember that …”** or add it in the **Memory** panel. Memory is stored in the local SQLite database and can be reviewed or removed there. Attach images to vision-capable models, paste an image into the composer, or use the screenshot button to select a screen/window/tab. Audio uploads are transcribed using the configured compatible transcription endpoint and model; set that model ID in the provider settings.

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
- The default Ollama endpoint is local. A remote `OLLAMA_URL` sends prompts, attachments, and retrieved text to that endpoint. Selecting an API provider sends conversation content and attachments to its configured endpoint.
- Web searches send query text to Bing. Fetching a page contacts that site, and retrieved web text is sent to the selected model provider.
- File tools are restricted to `workspace/`. Approved command execution is not isolated from your Windows account.
- The app does not OCR scanned PDFs or index image/audio content. Audio transcription requires a compatible transcription API. Generated content and research summaries can be wrong; review them before use.

## Development

- `server.py` serves the UI, calls Ollama, runs the agent loop, indexes documents, and handles file tools.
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
