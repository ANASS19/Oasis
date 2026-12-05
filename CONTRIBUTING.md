# Contributing

Oasis is an open-source, local-first agent harness for the open-model community. Contributions that connect more local runtimes, improve provider-neutral tool calling, preserve privacy, improve accessible UI, document handling, source attribution, and cross-platform setup are welcome.

## Before opening a pull request

- Keep user files, generated workspace content, browser history, and local vector data out of commits.
- Keep the default server bound to `127.0.0.1`.
- Add human approval for any new tool that executes commands or has external side effects.
- Keep web and file references visible in the assistant's final response.
- Update the README for new formats, dependencies, and setup steps.
- When adding a model runtime, document its API compatibility and which features (tools, vision, streaming usage, embeddings) it supports; keep the core agent independent from provider-specific fields where possible.
- Describe manual checks you performed and any limitations.

## Development setup

Run `setup.ps1` to create the virtual environment and install dependencies. Start the server with `python server.py` from that environment. The app is intentionally organized as a small Python server plus static browser files.
