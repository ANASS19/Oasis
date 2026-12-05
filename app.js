const $ = (selector) => document.querySelector(selector);
const state = { messages: [], busy: false, attachments: [], chats: [], activeId: null, pendingId: null, canStop: false, activeRequestId: null, chatAbort: null, stopRequested: false, stopNoticeAdded: false };
const STORE = 'oasis-chat-v1';
const CHAT_STORE = 'oasis-chats-v1';
let metricsTimer = null;

function renderMetrics(metrics) {
  if (!metrics) return;
  $('#metricsPanel').classList.remove('hidden');
  const number = (value) => Number.isFinite(Number(value)) ? Number(value).toLocaleString(undefined, { maximumFractionDigits: 2 }) : '—';
  $('#metricElapsed').textContent = `${number(metrics.elapsed_seconds)} s`;
  $('#metricFirstToken').textContent = metrics.time_to_first_token_seconds == null ? '—' : `${number(metrics.time_to_first_token_seconds)} s`;
  $('#metricInput').textContent = metrics.prompt_tokens == null ? '—' : `${metrics.prompt_count_source?.startsWith('estimated') || metrics.prompt_count_source === 'live estimate' ? '≈ ' : ''}${number(metrics.prompt_tokens)}`;
  $('#metricOutput').textContent = `${metrics.token_count_source?.startsWith('live') ? '≈ ' : ''}${number(metrics.generated_tokens)}`;
  $('#metricRate').textContent = `${number(metrics.tokens_per_second)} tok/s`;
  $('#metricLoad').textContent = metrics.load_seconds == null ? '—' : `${number(metrics.load_seconds)} s`;
  $('#metricCompute').textContent = metrics.compute_tflops_estimate == null ? 'Unavailable' : `≈ ${number(metrics.compute_tflops_estimate)}`;
  $('#metricNote').textContent = `Token counts: ${metrics.prompt_count_source || 'input pending'} / ${metrics.token_count_source || 'output live estimate'} · model FLOP/s is a dense-equivalent estimate, not GPU capacity; MoE and hosted models may differ.`;
}

function startMetricsMonitor() {
  stopMetricsMonitor();
  $('#metricsPanel').classList.remove('hidden');
  metricsTimer = setInterval(async () => {
    try { const response = await fetch('/api/progress', { cache: 'no-store' }); if (response.ok) renderMetrics(await response.json()); } catch { /* A missing telemetry update does not interrupt the chat. */ }
  }, 350);
}

function stopMetricsMonitor() {
  if (metricsTimer) clearInterval(metricsTimer);
  metricsTimer = null;
}

function safeText(value) {
  return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

function markdown(value) {
  const blocks = [];
  let html = safeText(value || '').replace(/```([\w+-]*)\n?([\s\S]*?)```/g, (_, lang, code) => {
    blocks.push(`<pre><code>${code.trimEnd()}</code></pre>`);
    return `\u0000${blocks.length - 1}\u0000`;
  });
  html = html.replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/^### (.+)$/gm, '<h3>$1</h3>').replace(/^## (.+)$/gm, '<h2>$1</h2>').replace(/^# (.+)$/gm, '<h1>$1</h1>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/\[([^\]]+)\]\((\/api\/download\?path=[^)]+|https?:\/\/[^)]+)\)/g, (_, label, href) => href.startsWith('/api/download') ? `<a href="${href}" download>${label}</a>` : `<a href="${href}" target="_blank" rel="noopener noreferrer">${label}</a>`);
  const lines = html.split('\n');
  let output = '', inList = false;
  for (const line of lines) {
    const item = line.match(/^\s*[-*+]\s+(.+)$/);
    if (item) {
      if (!inList) { output += '<ul>'; inList = true; }
      output += `<li>${item[1]}</li>`;
    } else {
      if (inList) { output += '</ul>'; inList = false; }
      const marker = line.match(/^\u0000(\d+)\u0000$/);
      if (marker) output += blocks[Number(marker[1])];
      else if (/^<h[1-3]>/.test(line)) output += line;
      else if (line.trim()) output += `<p>${line}</p>`;
    }
  }
  if (inList) output += '</ul>';
  return output;
}

function showConversation() {
  $('#welcome').classList.add('hidden');
  $('#conversation').classList.add('active');
  const container = $('#conversation');
  container.innerHTML = state.messages.map((m) => {
    const body = m.content.startsWith('__ERROR__') ? `<div class="error-box">${safeText(m.content.slice(9))}</div>` : markdown(m.content);
    return `<article class="message ${m.role}"><div class="avatar">${m.role === 'user' ? 'Y' : '✳'}</div><div class="message-body"><div class="message-role">${m.role === 'user' ? 'YOU' : 'OASIS'}</div><div class="message-content">${body}</div></div></article>`;
  }).join('');
  container.scrollTop = container.scrollHeight;
}

function persist() {
  if (!state.activeId) return;
  const active = state.chats.find((chat) => chat.id === state.activeId);
  if (!active) return;
  active.messages = state.messages.slice(-20).map((message) => ({
    role: message.role,
    content: message.content.slice(0, 8_000),
    ...(message.context ? { context: message.context.slice(0, 16_000) } : {}),
  }));
  active.updated = Date.now();
  state.chats.sort((a, b) => b.updated - a.updated);
  state.chats = state.chats.slice(0, 8);
  localStorage.setItem(CHAT_STORE, JSON.stringify(state.chats));
  localStorage.removeItem(STORE);
  renderChats();
}

function renderChats() {
  const list = $('#chatList');
  if (!list) return;
  if (!state.chats.length) { list.innerHTML = '<div class="empty-files">No chats yet.</div>'; return; }
  list.innerHTML = state.chats.map((chat) => `<button class="chat-item ${chat.id === state.activeId ? 'selected' : ''}" data-chat-id="${safeText(chat.id)}" title="${safeText(chat.title)}" ${state.busy || state.pendingId ? 'disabled' : ''}><span class="chat-item-icon">◦</span><span class="chat-item-title">${safeText(chat.title)}</span></button>`).join('');
}

function createChat() {
  const chat = { id: crypto.randomUUID(), title: 'New chat', messages: [], updated: Date.now() };
  state.chats.unshift(chat);
  state.activeId = chat.id;
  state.messages = [];
  persist();
}

function switchChat(id) {
  if (state.busy || state.pendingId) return;
  const chat = state.chats.find((item) => item.id === id);
  if (!chat) return;
  state.activeId = chat.id;
  state.messages = [...chat.messages];
  if (state.messages.length) showConversation();
  else {
    $('#conversation').innerHTML = '';
    $('#conversation').classList.remove('active');
    $('#welcome').classList.remove('hidden');
  }
  renderChats();
}

async function loadModels() {
  const status = $('#connectionStatus');
  const dot = document.querySelector('.status-dot');
  const select = $('#modelSelect');
  const selected = localStorage.getItem('oasis-model');
  $('#refreshModels').disabled = true;
  try {
    const response = await fetch('/api/models');
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Could not load models.');
    const models = data.models || [];
    select.innerHTML = models.length ? models.map((m) => `<option value="${safeText(m.name)}">${safeText(m.name)}</option>`).join('') : '<option value="">No models found</option>';
    if (selected && models.some((m) => m.name === selected)) select.value = selected;
    if (models.length) {
      status.textContent = `Ollama runtime · ${models.length} model${models.length === 1 ? '' : 's'}`;
      dot.className = 'status-dot online';
      localStorage.setItem('oasis-model', select.value);
    } else {
      status.textContent = 'Ollama runtime connected · add a model';
      dot.className = 'status-dot online';
    }
    $('#modelNote').textContent = models.length ? 'Using Ollama’s native runtime adapter. Other local runtimes can connect through the compatible endpoint option.' : 'Run ollama pull <model> to install a model, or select a compatible endpoint.';
    const embeddingModels = data.embedding_models || [];
    const embeddingSelect = $('#embeddingSelect');
    const previousEmbedding = localStorage.getItem('oasis-embedding');
    embeddingSelect.innerHTML = '<option value="">Select installed embedding model…</option>' + embeddingModels.map((m) => `<option value="${safeText(m.name)}">${safeText(m.name)}</option>`).join('');
    const preferred = (embeddingModels.some((m) => m.name === previousEmbedding) ? previousEmbedding : '') || embeddingModels.find((m) => m.name.startsWith('qwen3-embedding:8b'))?.name || embeddingModels.find((m) => m.name.startsWith('embeddinggemma'))?.name || '';
    if (preferred) embeddingSelect.value = preferred;
    localStorage.setItem('oasis-embedding', embeddingSelect.value);
    $('#knowledgeStatus').textContent = embeddingSelect.value ? `RAG uses ${embeddingSelect.value}. Keep the same model for indexing and search.` : 'Install an embedding model in Ollama, then refresh models.';
  } catch (error) {
    select.innerHTML = '<option value="">Ollama unavailable</option>';
    status.textContent = 'Native Ollama runtime is not connected';
    dot.className = 'status-dot offline';
    $('#modelNote').textContent = error.message;
    $('#embeddingSelect').innerHTML = '<option value="">Ollama unavailable</option>';
  } finally {
    $('#refreshModels').disabled = false;
  }
}

async function loadFiles() {
  try {
    const response = await fetch('/api/files');
    const data = await response.json();
    const list = $('#fileList');
    if (!data.files?.length) {
      list.innerHTML = '<div class="empty-files">No generated files yet.</div>';
      return;
    }
    list.innerHTML = data.files.map((file) => {
      const path = file.path.split('/').map(encodeURIComponent).join('/');
      const name = file.path.split('/').pop();
      return `<a class="file-item" href="/api/download?path=${path}" download title="${safeText(file.path)}"><span class="file-icon">↓</span><span class="file-name">${safeText(name)}</span></a>`;
    }).join('');
  } catch { /* The chat remains usable if the file sidebar is unavailable. */ }
}

async function loadKnowledge() {
  try {
    const response = await fetch('/api/knowledge');
    const data = await response.json();
    const list = $('#knowledgeList');
    if (!data.documents?.length) { list.innerHTML = '<div class="empty-files">No indexed documents yet.</div>'; return; }
    list.innerHTML = data.documents.map((doc) => `<div class="knowledge-item" title="${safeText(doc.name)}"><span class="file-icon">◈</span><span class="file-name">${safeText(doc.name)}</span><button data-delete-knowledge="${doc.id}" title="Remove from knowledge base">×</button></div><div class="knowledge-meta">${doc.chunks} chunks · ${safeText(doc.model)}</div>`).join('');
  } catch { /* The chat remains usable if the knowledge index is unavailable. */ }
}

async function loadMemory() {
  try {
    const response = await fetch('/api/memory');
    const data = await response.json();
    const list = $('#memoryList');
    if (!data.memories?.length) { list.innerHTML = '<div class="empty-files">No saved memories.</div>'; return; }
    list.innerHTML = data.memories.map((item) => `<div class="knowledge-item"><span class="file-name">${safeText(item.content)}</span><button data-delete-memory="${item.id}" title="Forget this memory">×</button></div>`).join('');
    list.querySelectorAll('[data-delete-memory]').forEach((button) => button.addEventListener('click', async () => {
      try {
        const response = await fetch('/api/memory/delete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: Number(button.dataset.deleteMemory) }) });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Could not delete memory.');
        $('#memoryStatus').textContent = 'Memory removed.';
        loadMemory();
      } catch (error) { $('#memoryStatus').textContent = error.message; }
    }));
  } catch (error) { $('#memoryStatus').textContent = error.message; }
}

async function fileBase64(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

async function indexKnowledge(files) {
  const embeddingModel = $('#embeddingSelect').value;
  if (!embeddingModel) { $('#knowledgeStatus').textContent = 'Install and select an embedding model first.'; return; }
  const oversized = files.filter((file) => file.size > 20 * 1024 * 1024);
  if (oversized.length) { $('#knowledgeStatus').textContent = `${oversized.map((file) => file.name).join(', ')} exceed the 20 MB per-file limit.`; return; }
  $('#indexKnowledge').disabled = true;
  $('#knowledgeStatus').textContent = `Indexing ${files.length} document(s) with ${embeddingModel}…`;
  try {
    const encoded = await Promise.all(files.slice(0, 8).map(async (file) => ({ name: file.name, base64: await fileBase64(file) })));
    const response = await fetch('/api/knowledge/index', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ embedding_model: embeddingModel, files: encoded }) });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Indexing failed.');
    const done = data.indexed.map((item) => `${item.name}: ${item.chunks} chunks`).join(' · ');
    const failed = data.errors.map((item) => `${item.name}: ${item.error}`).join(' · ');
    $('#knowledgeStatus').textContent = [done, failed].filter(Boolean).join(' | ') || 'No files indexed.';
    await loadKnowledge();
  } catch (error) {
    $('#knowledgeStatus').textContent = error.message;
  } finally {
    $('#indexKnowledge').disabled = false;
  }
}

function setBusy(value) {
  state.busy = value;
  $('#newChat').disabled = value || Boolean(state.pendingId);
  $('#clearChats').disabled = value || Boolean(state.pendingId);
  $('#startFresh').disabled = value || Boolean(state.pendingId);
  $('#indexKnowledge').disabled = value || Boolean(state.pendingId);
  $('#sendButton').disabled = value;
  $('#messageInput').disabled = value || Boolean(state.pendingId);
  $('#working').classList.toggle('hidden', !value);
  $('#stopButton').classList.toggle('hidden', !value || !state.canStop);
  $('#stopButton').disabled = false;
  const activeModel = $('#providerSelect')?.value === 'openai-compatible' ? $('#apiModel')?.value : $('#modelSelect')?.value;
  $('#workingText').textContent = value ? `Generating with ${activeModel || 'model'}…` : '';
  renderChats();
}

function showApproval(approval) {
  state.pendingId = approval.id;
  const box = $('#approvalBox');
  box.classList.remove('hidden');
  box.innerHTML = `<div class="approval-title">Oasis wants to run a command</div><div class="approval-command"><span>${safeText(approval.directory || 'workspace')}</span><code>${safeText(approval.command)}</code></div><p>This runs on your computer with your Windows account permissions. Review the command and code it will run before approving.</p><div class="approval-actions"><button id="rejectCommand" class="approval-reject">Decline</button><button id="approveCommand" class="approval-accept">Approve &amp; continue</button></div>`;
  $('#approveCommand').addEventListener('click', () => resolveApproval(true));
  $('#rejectCommand').addEventListener('click', () => resolveApproval(false));
  $('#messageInput').disabled = true;
  $('#sendButton').disabled = true;
}

function appendFinal(data) {
  state.pendingId = null;
  $('#approvalBox').classList.add('hidden');
  renderMetrics(data.metrics);
  if (data.attachment_context) {
    const lastUser = [...state.messages].reverse().find((message) => message.role === 'user');
    if (lastUser) lastUser.context = data.attachment_context.slice(0, 16_000);
  }
  const reply = data.reply || (data.files?.length ? 'I created the requested file(s).' : 'The model returned an empty reply. Try again or choose another model.');
  state.messages.push({ role: 'assistant', content: reply });
  if (data.files?.length) {
    for (const file of data.files) {
      const label = file.saved.split('/').pop();
      state.messages[state.messages.length - 1].content += `\n\n[Download ${label}](${file.download})`;
    }
    loadFiles();
  }
  if (data.sources?.length) {
    state.messages[state.messages.length - 1].content += `\n\nSources: ${data.sources.map((source) => `${source.name} (${Math.round(source.score * 100)}% match)`).join(', ')}`;
  }
  if (data.memory_saved || data.tool_log?.some((item) => item.tool === 'save_memory' && item.ok)) {
    if (data.memory_saved) $('#memoryStatus').textContent = 'Oasis saved this memory for future chats.';
    loadMemory();
  }
  showConversation();
  persist();
}

function addStoppedNotice() {
  if (state.stopNoticeAdded) return;
  state.stopNoticeAdded = true;
  state.messages.push({ role: 'assistant', content: 'Generation stopped.' });
  showConversation();
  persist();
}

async function stopGeneration() {
  if (!state.busy || !state.canStop || !state.activeRequestId) return;
  state.stopRequested = true;
  $('#stopButton').disabled = true;
  $('#stopButton').textContent = 'Stopping…';
  try {
    const response = await fetch('/api/stop', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ request_id: state.activeRequestId }) });
    const data = await response.json();
    if (!response.ok || !data.stopped) throw new Error(data.error || 'Could not stop the active request.');
    state.chatAbort?.abort();
    addStoppedNotice();
  } catch (error) {
    if (!state.chatAbort?.signal.aborted) {
      state.stopRequested = false;
      $('#workingText').textContent = error.message;
    }
  } finally {
    $('#stopButton').textContent = 'Stop';
    $('#stopButton').disabled = false;
  }
}

async function resolveApproval(approve) {
  const id = state.pendingId;
  if (!id) return;
  state.canStop = true;
  state.stopRequested = false;
  state.stopNoticeAdded = false;
  state.chatAbort = new AbortController();
  setBusy(true);
  startMetricsMonitor();
  try {
    const response = await fetch('/api/approve', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, approve }), signal: state.chatAbort.signal });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Command approval failed.');
    renderMetrics(data.metrics);
    if (data.requires_approval) showApproval(data.approval);
    else appendFinal(data);
  } catch (error) {
    if (state.stopRequested) { state.pendingId = null; $('#approvalBox').classList.add('hidden'); addStoppedNotice(); return; }
    state.pendingId = null;
    $('#approvalBox').classList.add('hidden');
    state.messages.push({ role: 'assistant', content: `__ERROR__${error.message}` });
    showConversation();
  } finally {
    state.canStop = false;
    state.chatAbort = null;
    if (!state.pendingId) state.activeRequestId = null;
    stopMetricsMonitor();
    setBusy(false);
    $('#messageInput').focus();
  }
}

async function sendMessage(text, attachments = []) {
  if (state.busy || (!text.trim() && !attachments.length)) return;
  const providerType = $('#providerSelect').value;
  const provider = providerType === 'openai-compatible' ? { type: providerType, base_url: $('#apiBaseUrl').value.trim(), api_key: $('#apiKey').value } : { type: 'ollama' };
  const model = providerType === 'openai-compatible' ? $('#apiModel').value.trim() : $('#modelSelect').value;
  if (!model) {
    $('#connectionStatus').textContent = providerType === 'ollama' ? 'Choose an installed Ollama model first' : 'Enter the API model ID first';
    return;
  }
  $('#welcome').classList.add('hidden');
  $('#conversation').classList.add('active');
  let prompt = text.trim() || (attachments.length ? 'Please read the attached file(s) and help me with them.' : '');
  const audio = attachments.filter((item) => item.mime?.startsWith('audio/'));
  if (audio.length) setBusy(true);
  try {
    for (const clip of audio) {
      const response = await fetch('/api/transcribe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ provider, model: $('#transcriptionModel').value.trim(), name: clip.name, mime: clip.mime, base64: clip.base64 }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Audio transcription failed.');
      prompt += `\n\n[Transcript from ${clip.name}]\n${data.text}`;
    }
  } catch (error) {
    state.messages.push({ role: 'assistant', content: `__ERROR__${error.message}` });
    showConversation(); setBusy(false); return;
  }
  if (!state.activeId) createChat();
  state.messages.push({ role: 'user', content: prompt + attachments.map((file) => `\n[Attached: ${file.name}]`).join(''), context: '' });
  const activeChat = state.chats.find((chat) => chat.id === state.activeId);
  if (activeChat && activeChat.title === 'New chat') activeChat.title = (prompt || 'Attached files').replace(/\s+/g, ' ').slice(0, 38);
  showConversation();
  persist();
  setBusy(true);
  state.activeRequestId = crypto.randomUUID();
  state.chatAbort = new AbortController();
  state.stopRequested = false;
  state.stopNoticeAdded = false;
  state.canStop = true;
  setBusy(true);
  startMetricsMonitor();
  try {
    const response = await fetch('/api/chat', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, provider, request_id: state.activeRequestId, messages: state.messages.slice(-40), attachments: attachments.filter((item) => !item.mime?.startsWith('audio/')), think: JSON.parse($('#thinkSelect').value), num_ctx: Number($('#contextSelect').value), embedding_model: $('#embeddingSelect').value }),
      signal: state.chatAbort.signal,
    });
    const data = await response.json();
    if (response.status === 409 && data.stopped) { addStoppedNotice(); return; }
    if (!response.ok) throw new Error(data.error || 'The assistant request failed.');
    renderMetrics(data.metrics);
    if (data.requires_approval) showApproval(data.approval);
    else appendFinal(data);
  } catch (error) {
    if (state.stopRequested) { addStoppedNotice(); return; }
    state.messages.push({ role: 'assistant', content: `__ERROR__${error.message}` });
    showConversation();
  } finally {
    state.canStop = false;
    state.chatAbort = null;
    if (!state.pendingId) state.activeRequestId = null;
    stopMetricsMonitor();
    setBusy(false);
    $('#messageInput').focus();
  }
}

function restore() {
  try {
    const chats = JSON.parse(localStorage.getItem(CHAT_STORE) || 'null');
    if (Array.isArray(chats)) state.chats = chats.filter((chat) => chat && typeof chat.id === 'string' && Array.isArray(chat.messages));
    if (!state.chats.length) {
      const oldMessages = JSON.parse(localStorage.getItem(STORE) || '[]');
      if (Array.isArray(oldMessages) && oldMessages.length) {
        state.chats = [{ id: crypto.randomUUID(), title: oldMessages.find((m) => m.role === 'user')?.content?.slice(0, 38) || 'Previous chat', messages: oldMessages, updated: Date.now() }];
      }
    }
    state.chats.sort((a, b) => b.updated - a.updated);
    state.chats = state.chats.slice(0, 8);
    if (state.chats.length) {
      state.activeId = state.chats[0].id;
      state.messages = state.chats[0].messages.filter((m) => ['user', 'assistant'].includes(m.role) && typeof m.content === 'string');
    }
  } catch { state.messages = []; }
  if (state.messages.length) showConversation();
  renderChats();
}

$('#chatForm').addEventListener('submit', (event) => {
  event.preventDefault();
  const input = $('#messageInput');
  const text = input.value;
  if (!text.trim() && !state.attachments.length) return;
  const attachments = [...state.attachments];
  state.attachments = [];
  $('#attachmentBar').innerHTML = '';
  $('#attachmentBar').classList.add('hidden');
  input.value = '';
  input.style.height = 'auto';
  sendMessage(text, attachments);
});
$('#messageInput').addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); $('#chatForm').requestSubmit(); }
});
$('#messageInput').addEventListener('input', (event) => {
  event.target.style.height = 'auto';
  event.target.style.height = `${Math.min(event.target.scrollHeight, 210)}px`;
});
$('#modelSelect').addEventListener('change', (event) => localStorage.setItem('oasis-model', event.target.value));
$('#thinkSelect').value = localStorage.getItem('oasis-think') || 'false';
$('#thinkSelect').addEventListener('change', (event) => localStorage.setItem('oasis-think', event.target.value));
$('#contextSelect').value = localStorage.getItem('oasis-context') || '8192';
$('#contextSelect').addEventListener('change', (event) => localStorage.setItem('oasis-context', event.target.value));
$('#embeddingSelect').addEventListener('change', (event) => { localStorage.setItem('oasis-embedding', event.target.value); $('#knowledgeStatus').textContent = 'Use the same embedding model that was used to index each document.'; });
$('#refreshModels').addEventListener('click', loadModels);
$('#refreshFiles').addEventListener('click', loadFiles);
$('#refreshKnowledge').addEventListener('click', loadKnowledge);
$('#refreshMemory').addEventListener('click', loadMemory);
$('#saveMemory').addEventListener('click', async () => {
  const field = $('#memoryInput');
  if (!field.value.trim()) { $('#memoryStatus').textContent = 'Enter a fact or preference first.'; return; }
  $('#saveMemory').disabled = true;
  try {
    const response = await fetch('/api/memory/add', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content: field.value }) });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Could not save memory.');
    field.value = '';
    $('#memoryStatus').textContent = 'Saved locally. Oasis can use this in future chats.';
    loadMemory();
  } catch (error) { $('#memoryStatus').textContent = error.message; }
  finally { $('#saveMemory').disabled = false; }
});
$('#indexKnowledge').addEventListener('click', () => $('#knowledgeInput').click());
$('#knowledgeInput').addEventListener('change', (event) => { if (event.target.files.length) indexKnowledge([...event.target.files]); event.target.value = ''; });
$('#knowledgeList').addEventListener('click', async (event) => {
  const button = event.target.closest('[data-delete-knowledge]');
  if (!button || !confirm('Remove this document from the local knowledge base?')) return;
  const response = await fetch('/api/knowledge/delete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: Number(button.dataset.deleteKnowledge) }) });
  const data = await response.json();
  if (!response.ok) $('#knowledgeStatus').textContent = data.error || 'Could not remove the document.';
  await loadKnowledge();
});
$('#fileInput').addEventListener('change', (event) => {
  const files = [...event.target.files];
  for (const file of files) {
    if (file.size > 20 * 1024 * 1024) {
      state.messages.push({ role: 'assistant', content: '__ERROR__' + file.name + ' is over the 20 MB per-file limit.' });
      showConversation();
      continue;
    }
    const ext = file.name.split('.').pop().toLowerCase();
    if (file.type.startsWith('image/') || file.type.startsWith('audio/')) {
      file.arrayBuffer().then((buffer) => {
        const bytes = new Uint8Array(buffer); let binary = '';
        for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        state.attachments.push({ name: file.name, mime: file.type || 'application/octet-stream', base64: btoa(binary) }); renderAttachments();
      });
    } else if (ext === 'docx' || ext === 'pdf') {
      file.arrayBuffer().then((buffer) => {
        const bytes = new Uint8Array(buffer);
        let binary = '';
        for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        state.attachments.push({ name: file.name, base64: btoa(binary) });
        renderAttachments();
      });
    } else {
      file.text().then((text) => {
        state.attachments.push({ name: file.name, text });
        renderAttachments();
      });
    }
  }
  event.target.value = '';
});

function renderAttachments() {
  const bar = $('#attachmentBar');
  if (!state.attachments.length) { bar.classList.add('hidden'); bar.innerHTML = ''; return; }
  bar.classList.remove('hidden');
  bar.innerHTML = state.attachments.map((file, index) => `<span class="attachment-chip">▤ ${safeText(file.name)} <button type="button" data-remove-attachment="${index}" aria-label="Remove attachment">×</button></span>`).join('');
  bar.querySelectorAll('[data-remove-attachment]').forEach((button) => button.addEventListener('click', () => {
    state.attachments.splice(Number(button.dataset.removeAttachment), 1);
    renderAttachments();
  }));
}

$('#providerSelect').addEventListener('change', () => {
  const api = $('#providerSelect').value === 'openai-compatible';
  $('#apiSettings').classList.toggle('hidden', !api);
  $('#modelSelect').classList.toggle('hidden', api);
  $('#refreshModels').classList.toggle('hidden', api);
  $('#modelNote').textContent = api ? 'Connect local runtimes such as LM Studio, vLLM, llama.cpp server, or LocalAI, as well as compatible hosted APIs.' : 'Ollama is one supported runtime. Connect other compatible local model servers with the endpoint option.';
  localStorage.setItem('oasis-provider', $('#providerSelect').value);
});
$('#apiBaseUrl').value = localStorage.getItem('oasis-api-base') || 'https://api.openai.com/v1';
$('#apiModel').value = localStorage.getItem('oasis-api-model') || '';
$('#transcriptionModel').value = localStorage.getItem('oasis-transcription-model') || '';
$('#providerSelect').value = localStorage.getItem('oasis-provider') || 'ollama';
$('#providerSelect').dispatchEvent(new Event('change'));
$('#apiBaseUrl').addEventListener('change', (event) => localStorage.setItem('oasis-api-base', event.target.value));
$('#apiModel').addEventListener('change', (event) => localStorage.setItem('oasis-api-model', event.target.value));
$('#transcriptionModel').addEventListener('change', (event) => localStorage.setItem('oasis-transcription-model', event.target.value));

async function addMediaFile(file) {
  const buffer = await file.arrayBuffer(); const bytes = new Uint8Array(buffer); let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  state.attachments.push({ name: file.name || 'pasted-image.png', mime: file.type || 'image/png', base64: btoa(binary) }); renderAttachments();
}
$('#messageInput').addEventListener('paste', (event) => {
  const file = [...(event.clipboardData?.items || [])].map((item) => item.getAsFile()).find((item) => item?.type.startsWith('image/'));
  if (file) { event.preventDefault(); addMediaFile(file); }
});
$('#captureScreen').addEventListener('click', async () => {
  try {
    const stream = await navigator.mediaDevices.getDisplayMedia({ video: true });
    const video = document.createElement('video'); video.srcObject = stream; await video.play();
    const canvas = document.createElement('canvas'); canvas.width = video.videoWidth; canvas.height = video.videoHeight;
    canvas.getContext('2d').drawImage(video, 0, 0); stream.getTracks().forEach((track) => track.stop());
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (blob) await addMediaFile(new File([blob], `screenshot-${Date.now()}.png`, { type: 'image/png' }));
  } catch (error) { if (error.name !== 'NotAllowedError') alert(`Screenshot capture failed: ${error.message}`); }
});
$('#newChat').addEventListener('click', () => {
  createChat();
  state.attachments = [];
  renderAttachments();
  $('#conversation').innerHTML = '';
  $('#conversation').classList.remove('active');
  $('#welcome').classList.remove('hidden');
  $('#messageInput').focus();
});
$('#stopButton').addEventListener('click', stopGeneration);
$('#chatList').addEventListener('click', (event) => {
  const button = event.target.closest('[data-chat-id]');
  if (button) switchChat(button.dataset.chatId);
});
function clearChatHistory() {
  state.chats = [];
  state.activeId = null;
  state.messages = [];
  localStorage.removeItem(CHAT_STORE);
  localStorage.removeItem(STORE);
  $('#conversation').innerHTML = '';
  $('#conversation').classList.remove('active');
  $('#welcome').classList.remove('hidden');
  renderChats();
}

$('#clearChats').addEventListener('click', () => {
  if (!confirm('Clear chat history saved in this browser?')) return;
  clearChatHistory();
});

$('#startFresh').addEventListener('click', async () => {
  if (!confirm('Clear chat history in this browser and delete all saved Oasis memories? This cannot be undone.')) return;
  $('#startFresh').disabled = true;
  try {
    const response = await fetch('/api/memory/clear', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Could not clear saved memories.');
    clearChatHistory();
    state.attachments = [];
    renderAttachments();
    await loadMemory();
    $('#memoryStatus').textContent = 'Chat history and saved memories were cleared.';
    $('#messageInput').value = '';
  } catch (error) {
    $('#memoryStatus').textContent = error.message;
  } finally {
    $('#startFresh').disabled = false;
  }
});
document.querySelectorAll('.suggestion').forEach((button) => button.addEventListener('click', () => {
  $('#messageInput').value = button.dataset.prompt;
  $('#messageInput').focus();
}));

restore();
loadModels();
loadFiles();
loadKnowledge();
loadMemory();
