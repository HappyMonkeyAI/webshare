(() => {
  'use strict';

  const dropZone = document.getElementById('drop-zone');
  const fileInput = document.getElementById('file-input');
  const browseBtn = document.getElementById('browse-btn');
  const linkForm = document.getElementById('link-form');
  const linkInput = document.getElementById('link-input');
  const linkSubmitBtn = document.getElementById('link-submit-btn');
  const tablist = document.querySelector('.recent-tablist');
  const filesTab = document.getElementById('files-tab');
  const linksTab = document.getElementById('links-tab');
  const filesCount = document.getElementById('files-count');
  const linksCount = document.getElementById('links-count');
  const filesPanel = document.getElementById('files-panel');
  const linksPanel = document.getElementById('links-panel');
  const fileList = document.getElementById('file-list');
  const linkList = document.getElementById('link-list');
  const emptyState = document.getElementById('empty-state');
  const linksEmptyState = document.getElementById('links-empty-state');
  const copyStatus = document.getElementById('copy-status');
  const refreshBtn = document.getElementById('refresh-btn');

  const uploadStatus = document.getElementById('upload-status');
  const progressWrap = document.getElementById('upload-progress-wrap');
  const progressBar = document.getElementById('upload-progress-bar');
  const statusText = document.getElementById('upload-status-text');

  const fileModalEl = document.getElementById('file-modal');
  const fileModal = new bootstrap.Modal(fileModalEl);
  const modalTitle = document.getElementById('file-modal-title');
  const previewWrap = document.getElementById('preview-wrap');
  const previewImg = document.getElementById('preview-img');
  const previewDownloadBtn = document.getElementById('preview-download-btn');
  const previewPlaceholder = document.getElementById('preview-placeholder');
  const placeholderIcon = document.getElementById('placeholder-icon');
  const detailSize = document.getElementById('detail-size');
  const detailType = document.getElementById('detail-type');
  const detailUploaded = document.getElementById('detail-uploaded');
  const downloadBtn = document.getElementById('download-btn');
  const deleteBtn = document.getElementById('delete-btn');
  const prevFileBtn = document.getElementById('prev-file-btn');
  const nextFileBtn = document.getElementById('next-file-btn');

  const lockScreen = document.getElementById('lock-screen');
  const pinForm = document.getElementById('pin-form');
  const pinInput = document.getElementById('pin-input');
  const pinError = document.getElementById('pin-error');
  const lockBtn = document.getElementById('lock-btn');

  const filesById = new Map();
  const linksById = new Map();
  const copyTimers = new WeakMap();
  let currentId = null;
  let activeTab = 'files';
  let lastCopyAnnouncement = '';
  let locked = true;
  let pinEnabled = false;

  const tabs = [
    { name: 'files', tab: filesTab, panel: filesPanel },
    { name: 'links', tab: linksTab, panel: linksPanel },
  ];

  function selectTab(name, { focus = false } = {}) {
    activeTab = name === 'links' ? 'links' : 'files';
    for (const item of tabs) {
      const selected = item.name === activeTab;
      item.tab.setAttribute('aria-selected', String(selected));
      item.tab.tabIndex = selected ? 0 : -1;
      if (selected) {
        item.panel.removeAttribute('hidden');
        if (focus) item.tab.focus();
      } else {
        item.panel.setAttribute('hidden', 'until-found');
      }
    }
  }

  function showLock() {
    locked = true;
    fileModal.hide();
    lockScreen.classList.remove('d-none');
    pinInput.focus();
  }

  function hideLock() {
    locked = false;
    lockScreen.classList.add('d-none');
    pinError.classList.add('d-none');
  }

  async function checkAuth() {
    try {
      const res = await fetch('/api/auth/status');
      const data = res.ok ? await res.json() : null;
      pinEnabled = Boolean(data && data.enabled);
      if (data && data.authorized) {
        hideLock();
        lockBtn.classList.toggle('d-none', !pinEnabled);
        return true;
      }
    } catch {
      /* network failure — fall through to lock */
    }
    showLock();
    return false;
  }

  function formatBytes(bytes) {
    if (bytes === 0) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
    const value = bytes / Math.pow(1024, i);
    const formatted = value >= 100 || i === 0 ? Math.round(value) : value.toFixed(1);
    return `${String(formatted).replace(/\.0$/, '')} ${units[i]}`;
  }

  function timeAgo(isoString) {
    const seconds = Math.floor((Date.now() - new Date(isoString).getTime()) / 1000);
    if (seconds < 60) return 'just now';
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes} min ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours} h ago`;
    const days = Math.floor(hours / 24);
    if (days < 7) return `${days} day${days === 1 ? '' : 's'} ago`;
    return new Date(isoString).toLocaleDateString();
  }

  function typeIcon(entry) {
    if (entry.isImage) return 'bi-file-earmark-image';
    if (entry.mime.startsWith('video/')) return 'bi-file-earmark-play';
    if (entry.mime.startsWith('audio/')) return 'bi-file-earmark-music';
    if (entry.mime === 'application/pdf') return 'bi-file-earmark-pdf';
    if (/zip|compressed|tar|rar|7z/.test(entry.mime)) return 'bi-file-earmark-zip';
    if (/json|javascript|xml|html|css/.test(entry.mime)) return 'bi-file-earmark-code';
    if (entry.mime.startsWith('text/')) return 'bi-file-earmark-text';
    return 'bi-file-earmark';
  }

  function fileUrl(entry) {
    return `/api/files/${entry.id}`;
  }

  const mimeExtensions = {
    'image/png': '.png',
    'image/jpeg': '.jpg',
    'image/gif': '.gif',
    'image/webp': '.webp',
    'image/svg+xml': '.svg',
    'text/plain': '.txt',
    'text/html': '.html',
    'application/pdf': '.pdf',
  };

  function parseHttpUrl(raw, { allowBareHost = false } = {}) {
    if (typeof raw !== 'string') return null;
    let candidate = raw.trim();
    if (!candidate || candidate.length > 4096 || /\s/.test(candidate)) return null;
    if (
      allowBareHost &&
      !candidate.includes('://') &&
      !/^[a-z][a-z0-9+.-]*:/i.test(candidate) &&
      /^[a-z0-9-]+(\.[a-z0-9-]+)+([:/?#].*)?$/i.test(candidate)
    ) {
      candidate = `https://${candidate}`;
    }
    let parsed;
    try {
      parsed = new URL(candidate);
    } catch {
      return null;
    }
    if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || !parsed.hostname) {
      return null;
    }
    return parsed.href;
  }

  function displayUrl(entry) {
    try {
      const parsed = new URL(entry.url);
      let text = entry.url.replace(/^https?:\/\//i, '');
      if (parsed.pathname === '/' && !parsed.search && !parsed.hash) {
        text = text.replace(/\/$/, '');
      }
      return text;
    } catch {
      return entry.url.replace(/^https?:\/\//i, '');
    }
  }

  function legacyCopy(text) {
    const previousFocus = document.activeElement;
    const field = document.createElement('textarea');
    field.value = text;
    field.setAttribute('readonly', '');
    field.style.cssText = 'position:fixed;inset-block-start:0;opacity:0';
    document.body.append(field);
    field.select();
    try {
      return typeof document.execCommand === 'function' && document.execCommand('copy');
    } catch {
      return false;
    } finally {
      field.remove();
      if (previousFocus && typeof previousFocus.focus === 'function') {
        previousFocus.focus({ preventScroll: true });
      }
    }
  }

  function reportCopy(button, ok) {
    clearTimeout(copyTimers.get(button));
    button.removeAttribute('data-copied');
    button.removeAttribute('data-failed');
    const icon = button.querySelector('i');
    if (icon) {
      icon.className = ok ? 'bi bi-check-lg' : 'bi bi-exclamation-lg';
    }
    button.setAttribute(ok ? 'data-copied' : 'data-failed', '');

    let message = ok ? 'Copied' : 'Copy failed';
    if (message === lastCopyAnnouncement) message += '\u00A0';
    lastCopyAnnouncement = message;
    copyStatus.textContent = '';
    copyStatus.textContent = message;

    copyTimers.set(button, setTimeout(() => {
      button.removeAttribute('data-copied');
      button.removeAttribute('data-failed');
      if (icon) icon.className = 'bi bi-clipboard';
      copyStatus.textContent = '';
    }, 2000));
  }

  async function copyLink(url, button) {
    let copied = false;
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        await navigator.clipboard.writeText(url);
        copied = true;
      } catch {
        copied = legacyCopy(url);
      }
    } else {
      copied = legacyCopy(url);
    }
    reportCopy(button, copied);
  }

  function extractDroppedUrl(dataTransfer) {
    if (!dataTransfer) return null;
    const uriList = dataTransfer.getData('text/uri-list');
    if (uriList) {
      for (const rawLine of uriList.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith('#')) continue;
        const parsed = parseHttpUrl(line, { allowBareHost: false });
        if (parsed) return parsed;
      }
    }
    const plain = dataTransfer.getData('text/plain');
    return parseHttpUrl(plain, { allowBareHost: false });
  }

  function pasteFiles(e) {
    if (locked) return false;
    const items = e.clipboardData && e.clipboardData.files;
    if (!items || items.length === 0) return false;

    e.preventDefault();
    const files = Array.from(items).map((file, i) => {
      if (file.name) return file;
      const stamp = `${Date.now()}-${i + 1}`;
      const kind = file.type.startsWith('image/') ? 'pasted-image' : 'pasted-file';
      return new File([file], `${kind}-${stamp}${mimeExtensions[file.type] || ''}`, {
        type: file.type,
      });
    });
    uploadFiles(files);
    return true;
  }

  async function loadList() {
    try {
      const res = await fetch('/api/files');
      if (res.status === 401) {
        showLock();
        return;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const files = await res.json();
      filesById.clear();
      files.forEach((f) => filesById.set(f.id, f));
      renderList(files);
    } catch (err) {
      statusText.textContent = 'Could not load the file list.';
      uploadStatus.classList.remove('d-none');
      progressWrap.classList.add('d-none');
    }
  }

  function renderList(files) {
    fileList.replaceChildren();
    filesCount.textContent = String(files.length);
    emptyState.classList.toggle('d-none', files.length > 0);

    for (const entry of files) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'file-item-btn';
      button.addEventListener('click', () => openFile(entry.id));

      if (entry.isImage) {
        const img = document.createElement('img');
        img.src = fileUrl(entry);
        img.alt = '';
        img.loading = 'lazy';
        img.className = 'file-thumb';
        button.appendChild(img);
      } else {
        const icon = document.createElement('span');
        icon.className = 'type-icon';
        const i = document.createElement('i');
        i.className = `bi ${typeIcon(entry)}`;
        i.setAttribute('aria-hidden', 'true');
        icon.appendChild(i);
        button.appendChild(icon);
      }

      const textWrap = document.createElement('div');
      textWrap.className = 'flex-grow-1 min-w-0';

      const name = document.createElement('div');
      name.className = 'file-name text-truncate';
      name.textContent = entry.name;

      const meta = document.createElement('div');
      meta.className = 'small text-muted';
      meta.textContent = `${formatBytes(entry.size)} · ${timeAgo(entry.uploadedAt)}`;

      textWrap.appendChild(name);
      textWrap.appendChild(meta);
      button.appendChild(textWrap);

      const chevron = document.createElement('i');
      chevron.className = 'bi bi-chevron-right text-muted small';
      chevron.setAttribute('aria-hidden', 'true');
      button.appendChild(chevron);

      const deleteButton = document.createElement('button');
      deleteButton.type = 'button';
      deleteButton.className = 'file-delete-btn';
      deleteButton.setAttribute('aria-label', `Delete ${entry.name}`);
      deleteButton.title = 'Delete file';
      const deleteIcon = document.createElement('i');
      deleteIcon.className = 'bi bi-x-lg';
      deleteIcon.setAttribute('aria-hidden', 'true');
      deleteButton.appendChild(deleteIcon);
      deleteButton.addEventListener('click', () => deleteFile(entry.id));

      const row = document.createElement('div');
      row.className = 'file-item-row';
      row.appendChild(button);
      row.appendChild(deleteButton);

      const li = document.createElement('li');
      li.className = 'list-group-item p-0';
      li.appendChild(row);
      fileList.appendChild(li);
    }
  }

  function renderFile(entry) {
    modalTitle.textContent = entry.name;
    modalTitle.title = entry.name;

    const url = fileUrl(entry);
    const downloadUrl = `${url}?download=1`;
    downloadBtn.href = downloadUrl;
    previewDownloadBtn.href = downloadUrl;

    if (entry.isImage) {
      previewImg.src = url;
      previewImg.alt = `Preview of ${entry.name}`;
      previewWrap.classList.remove('d-none');
      previewPlaceholder.classList.add('d-none');
    } else {
      previewImg.removeAttribute('src');
      previewImg.alt = '';
      previewWrap.classList.add('d-none');
      placeholderIcon.className = `bi ${typeIcon(entry)}`;
      previewPlaceholder.classList.remove('d-none');
    }

    detailSize.textContent = formatBytes(entry.size);
    detailType.textContent = entry.mime;
    detailUploaded.textContent = new Date(entry.uploadedAt).toLocaleString();

    updateNav();
  }

  function openFile(id) {
    const entry = filesById.get(id);
    if (!entry) return;
    currentId = id;
    renderFile(entry);
    fileModal.show();
  }

  function orderedIds() {
    return Array.from(filesById.keys());
  }

  function updateNav() {
    const ids = orderedIds();
    const idx = ids.indexOf(currentId);
    prevFileBtn.disabled = idx <= 0;
    nextFileBtn.disabled = idx === -1 || idx >= ids.length - 1;
  }

  function step(direction) {
    const ids = orderedIds();
    const idx = ids.indexOf(currentId);
    const nextIdx = idx + direction;
    if (nextIdx < 0 || nextIdx >= ids.length) return;
    const entry = filesById.get(ids[nextIdx]);
    if (!entry) return;
    currentId = ids[nextIdx];
    renderFile(entry);
  }

  async function deleteFile(id) {
    const entry = filesById.get(id);
    const name = entry ? entry.name : 'this file';
    if (!window.confirm(`Delete "${name}"? This cannot be undone.`)) return;

    let res;
    try {
      res = await fetch(`/api/files/${id}`, { method: 'DELETE' });
    } catch {
      window.alert('Could not delete the file. Please try again.');
      return;
    }
    if (res.status === 401) {
      showLock();
      return;
    }
    if (!res.ok) {
      window.alert('Could not delete the file. Please try again.');
      return;
    }

    filesById.delete(id);
    if (id === currentId) {
      currentId = null;
      fileModal.hide();
    }
    renderList(Array.from(filesById.values()));
  }

  async function loadLinks() {
    try {
      const res = await fetch('/api/links');
      if (res.status === 401) {
        showLock();
        return;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const linkEntries = await res.json();
      linksById.clear();
      linkEntries.forEach((entry) => linksById.set(entry.id, entry));
      renderLinks(linkEntries);
    } catch {
      showStatus('Could not load the link list.', true);
    }
  }

  function renderLinks(linkEntries) {
    linkList.replaceChildren();
    linksCount.textContent = String(linkEntries.length);
    linksEmptyState.classList.toggle('d-none', linkEntries.length > 0);

    for (const entry of linkEntries) {
      const safeHref = parseHttpUrl(entry.url);
      if (!safeHref) continue;

      const label = displayUrl(entry);

      const anchor = document.createElement('a');
      anchor.className = 'link-item-anchor';
      anchor.href = safeHref;
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
      anchor.title = safeHref;

      const icon = document.createElement('span');
      icon.className = 'type-icon';
      const iconEl = document.createElement('i');
      iconEl.className = 'bi bi-link-45deg';
      iconEl.setAttribute('aria-hidden', 'true');
      icon.appendChild(iconEl);
      anchor.appendChild(icon);

      const textWrap = document.createElement('div');
      textWrap.className = 'flex-grow-1 min-w-0';

      const name = document.createElement('div');
      name.className = 'file-name link-url text-truncate';
      name.textContent = label;

      const meta = document.createElement('div');
      meta.className = 'small text-muted text-truncate';
      const ago = timeAgo(entry.createdAt);
      meta.textContent = entry.host && label !== entry.host ? `${entry.host} · ${ago}` : ago;

      textWrap.appendChild(name);
      textWrap.appendChild(meta);
      anchor.appendChild(textWrap);

      const extIcon = document.createElement('i');
      extIcon.className = 'bi bi-box-arrow-up-right text-muted small';
      extIcon.setAttribute('aria-hidden', 'true');
      anchor.appendChild(extIcon);

      const copyButton = document.createElement('button');
      copyButton.type = 'button';
      copyButton.className = 'link-copy-btn';
      copyButton.setAttribute('aria-label', `Copy link ${label}`);
      copyButton.title = 'Copy link';
      const copyIcon = document.createElement('i');
      copyIcon.className = 'bi bi-clipboard';
      copyIcon.setAttribute('aria-hidden', 'true');
      copyButton.appendChild(copyIcon);
      copyButton.addEventListener('click', () => copyLink(safeHref, copyButton));

      const deleteButton = document.createElement('button');
      deleteButton.type = 'button';
      deleteButton.className = 'file-delete-btn';
      deleteButton.setAttribute('aria-label', `Delete link ${label}`);
      deleteButton.title = 'Delete link';
      const deleteIcon = document.createElement('i');
      deleteIcon.className = 'bi bi-x-lg';
      deleteIcon.setAttribute('aria-hidden', 'true');
      deleteButton.appendChild(deleteIcon);
      deleteButton.addEventListener('click', () => deleteLink(entry.id));

      const row = document.createElement('div');
      row.className = 'file-item-row';
      row.dataset.linkId = entry.id;
      row.appendChild(anchor);
      row.appendChild(copyButton);
      row.appendChild(deleteButton);

      const li = document.createElement('li');
      li.className = 'list-group-item p-0';
      li.appendChild(row);
      linkList.appendChild(li);
    }
  }

  async function addLink(rawUrl, { allowBareHost = false, fromForm = false } = {}) {
    if (locked) return false;
    const url = parseHttpUrl(rawUrl, { allowBareHost });
    if (!url) {
      if (fromForm) {
        linkInput.setAttribute('aria-invalid', 'true');
        showStatus('Enter a valid http:// or https:// link.', true);
        linkInput.focus();
      }
      return false;
    }

    if (fromForm) linkInput.removeAttribute('aria-invalid');
    linkSubmitBtn.disabled = true;
    try {
      const res = await fetch('/api/links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
      });
      if (res.status === 401) {
        showLock();
        return false;
      }
      if (!res.ok) {
        let message = `Could not share link (HTTP ${res.status}).`;
        try {
          const body = await res.json();
          if (body && body.error) message = body.error;
        } catch { /* keep default message */ }
        if (fromForm) linkInput.setAttribute('aria-invalid', 'true');
        showStatus(message, true);
        return false;
      }
      if (fromForm) linkInput.value = '';
      showStatus('Link shared.');
      selectTab('links');
      await loadLinks();
      return true;
    } catch {
      showStatus('Could not share link: network error.', true);
      return false;
    } finally {
      linkSubmitBtn.disabled = false;
    }
  }

  async function deleteLink(id) {
    const entry = linksById.get(id);
    const label = entry ? displayUrl(entry) : 'this link';
    if (!window.confirm(`Delete link "${label}"? This cannot be undone.`)) return;

    let res;
    try {
      res = await fetch(`/api/links/${id}`, { method: 'DELETE' });
    } catch {
      window.alert('Could not delete the link. Please try again.');
      return;
    }
    if (res.status === 401) {
      showLock();
      return;
    }
    if (!res.ok) {
      window.alert('Could not delete the link. Please try again.');
      return;
    }

    linksById.delete(id);
    renderLinks(Array.from(linksById.values()));
  }

  function setProgress(fraction) {
    const pct = Math.round(fraction * 100);
    progressWrap.classList.remove('d-none');
    progressBar.style.width = `${pct}%`;
    progressWrap.setAttribute('aria-valuenow', String(pct));
    progressBar.textContent = pct >= 10 ? `${pct}%` : '';
  }

  function showStatus(message, isError) {
    uploadStatus.classList.remove('d-none');
    progressWrap.classList.add('d-none');
    statusText.textContent = message;
    statusText.classList.toggle('text-danger', Boolean(isError));
    statusText.classList.toggle('text-muted', !isError);
  }

  function uploadFiles(fileListInput) {
    const files = Array.from(fileListInput);
    if (files.length === 0) return;

    const formData = new FormData();
    for (const file of files) formData.append('files', file);

    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/files');

    uploadStatus.classList.remove('d-none');
    statusText.classList.remove('text-danger');
    statusText.classList.add('text-muted');
    statusText.textContent = `Uploading ${files.length === 1 ? files[0].name : `${files.length} files`}…`;
    setProgress(0);

    xhr.upload.addEventListener('progress', (e) => {
      if (e.lengthComputable) setProgress(e.loaded / e.total);
    });

    xhr.addEventListener('load', () => {
      fileInput.value = '';
      if (xhr.status >= 200 && xhr.status < 300) {
        const count = files.length;
        showStatus(`Uploaded ${count === 1 ? '1 file' : `${count} files`} successfully.`);
        selectTab('files');
        loadList();
      } else {
        let message = `Upload failed (HTTP ${xhr.status}).`;
        try {
          const body = JSON.parse(xhr.responseText);
          if (body.error) message = `Upload failed: ${body.error}`;
        } catch { /* keep default message */ }
        showStatus(message, true);
      }
    });

    xhr.addEventListener('error', () => {
      fileInput.value = '';
      showStatus('Upload failed: network error.', true);
    });

    xhr.send(formData);
  }

  function openPicker() {
    fileInput.click();
  }

  dropZone.addEventListener('click', (e) => {
    if (e.target.closest('#browse-btn')) return;
    openPicker();
  });

  dropZone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      openPicker();
    }
  });

  browseBtn.addEventListener('click', openPicker);
  fileInput.addEventListener('change', () => uploadFiles(fileInput.files));

  linkForm.addEventListener('submit', (e) => {
    e.preventDefault();
    addLink(linkInput.value, { allowBareHost: true, fromForm: true });
  });

  linkInput.addEventListener('input', () => {
    linkInput.removeAttribute('aria-invalid');
  });

  for (const item of tabs) {
    item.tab.addEventListener('click', () => selectTab(item.name));
    item.panel.addEventListener('beforematch', () => selectTab(item.name));
  }

  tablist.addEventListener('keydown', (e) => {
    const idx = tabs.findIndex((item) => item.name === activeTab);
    if (idx === -1) return;
    let nextIdx = null;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = tabs.length - 1;
    if (nextIdx === null) return;
    e.preventDefault();
    selectTab(tabs[nextIdx].name, { focus: true });
  });

  ['dragover', 'drop'].forEach((eventName) => {
    document.addEventListener(eventName, (e) => e.preventDefault());
  });

  ['dragenter', 'dragover'].forEach((eventName) => {
    dropZone.addEventListener(eventName, (e) => {
      e.preventDefault();
      dropZone.classList.add('drag-over');
    });
  });

  dropZone.addEventListener('dragleave', (e) => {
    if (!dropZone.contains(e.relatedTarget)) {
      dropZone.classList.remove('drag-over');
    }
  });

  dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropZone.classList.remove('drag-over');
    if (locked) return;
    if (e.dataTransfer && e.dataTransfer.files.length > 0) {
      uploadFiles(e.dataTransfer.files);
      return;
    }
    const droppedUrl = extractDroppedUrl(e.dataTransfer);
    if (droppedUrl) {
      addLink(droppedUrl);
    }
  });

  document.addEventListener('paste', (e) => {
    if (pasteFiles(e)) return;
    if (locked) return;
    if (e.target && typeof e.target.closest === 'function' && e.target.closest('input, textarea, [contenteditable="true"]')) return;
    const text = e.clipboardData && e.clipboardData.getData('text/plain');
    const url = parseHttpUrl(text, { allowBareHost: false });
    if (url) {
      e.preventDefault();
      addLink(url);
    }
  });

  refreshBtn.addEventListener('click', () => {
    loadList();
    loadLinks();
  });

  prevFileBtn.addEventListener('click', () => step(-1));
  nextFileBtn.addEventListener('click', () => step(1));
  deleteBtn.addEventListener('click', () => {
    if (currentId) deleteFile(currentId);
  });

  document.addEventListener('keydown', (e) => {
    if (!fileModalEl.classList.contains('show')) return;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      step(-1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      step(1);
    }
  });

  let eventSource = null;

  function startEvents() {
    if (!eventSource && 'EventSource' in window) {
      eventSource = new EventSource('/api/events');
      eventSource.addEventListener('files-changed', () => loadList());
      eventSource.addEventListener('links-changed', () => loadLinks());
    }
  }

  pinForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    pinError.classList.add('d-none');
    const pin = pinInput.value;
    if (!pin) return;
    try {
      const res = await fetch('/api/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin }),
      });
      if (res.ok) {
        pinInput.value = '';
        pinEnabled = true;
        hideLock();
        lockBtn.classList.remove('d-none');
        startEvents();
        loadList();
        loadLinks();
        return;
      }
    } catch {
      /* fall through to error */
    }
    pinError.classList.remove('d-none');
    pinInput.value = '';
    pinInput.focus();
  });

  lockBtn.addEventListener('click', async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } catch {
      /* lock regardless */
    }
    lockBtn.classList.add('d-none');
    showLock();
  });

  const pollTimer = setInterval(() => {
    if (locked) return;
    if (document.visibilityState !== 'visible') return;
    const currentNames = Array.from(fileList.querySelectorAll('.file-name'))
      .map((el) => el.textContent)
      .join('\n');
    fetch('/api/files')
      .then((res) => {
        if (res.status === 401) showLock();
        return res.ok ? res.json() : null;
      })
      .then((files) => {
        if (!files || locked) return;
        const incoming = files.map((f) => f.name).join('\n');
        if (incoming !== currentNames || files.length !== fileList.children.length) {
          filesById.clear();
          files.forEach((f) => filesById.set(f.id, f));
          renderList(files);
        }
      })
      .catch(() => {});

    const currentLinkIds = Array.from(linksById.keys()).join('\n');
    fetch('/api/links')
      .then((res) => {
        if (res.status === 401) showLock();
        return res.ok ? res.json() : null;
      })
      .then((linkEntries) => {
        if (!linkEntries || locked) return;
        const incomingIds = linkEntries.map((l) => l.id).join('\n');
        if (incomingIds !== currentLinkIds || linkEntries.length !== linkList.children.length) {
          linksById.clear();
          linkEntries.forEach((l) => linksById.set(l.id, l));
          renderLinks(linkEntries);
        }
      })
      .catch(() => {});
  }, 15000);

  async function init() {
    if (!(await checkAuth())) return;
    startEvents();
    loadList();
    loadLinks();
  }

  init();
})();
