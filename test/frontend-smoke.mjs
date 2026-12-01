import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { JSDOM } from 'jsdom';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const html = readFileSync(path.join(root, 'public', 'index.html'), 'utf8');
const appJs = readFileSync(path.join(root, 'public', 'js', 'app.js'), 'utf8');

const fixtures = [
  {
    id: 'aaaa1111bbbb2222',
    name: 'photo.png',
    size: 2048,
    mime: 'image/png',
    uploadedAt: new Date(Date.now() - 5 * 60 * 1000).toISOString(),
    isImage: true,
  },
  {
    id: 'cccc3333dddd4444',
    name: 'report.pdf',
    size: 1048576,
    mime: 'application/pdf',
    uploadedAt: new Date(Date.now() - 3 * 3600 * 1000).toISOString(),
    isImage: false,
  },
];

const linkFixtures = [
  {
    id: 'eeee5555ffff6666',
    url: 'https://example.com/guide?ref=lan',
    host: 'example.com',
    createdAt: new Date(Date.now() - 2 * 60 * 1000).toISOString(),
  },
];

let modalShown = 0;
let modalHidden = 0;
let fetchedUrls = [];
let deleteCalled = null;
let sentForms = [];
let copiedTexts = [];
let linkState = linkFixtures.map((l) => ({ ...l }));
let nextLinkSeq = 1;
const sseHandlers = new Map();

const dom = new JSDOM(html, {
  url: 'http://localhost/',
  runScripts: 'outside-only',
  pretendToBeVisual: true,
});
const { window } = dom;

window.confirm = () => true;
window.alert = () => {};
Object.defineProperty(window.navigator, 'clipboard', {
  configurable: true,
  value: {
    writeText: (text) => {
      copiedTexts.push(text);
      return Promise.resolve();
    },
  },
});

window.bootstrap = {
  Modal: class {
    show() {
      modalShown += 1;
    }

    hide() {
      modalHidden += 1;
    }
  },
};

window.EventSource = class {
  constructor(url) {
    fetchedUrls.push(String(url));
  }

  addEventListener(type, cb) {
    sseHandlers.set(type, cb);
  }
};

window.fetch = (url, opts = {}) => {
  const target = String(url);
  fetchedUrls.push(target);
  if (opts.method === 'DELETE') {
    deleteCalled = target;
    if (target.startsWith('/api/links/')) {
      const id = target.split('/').pop();
      linkState = linkState.filter((l) => l.id !== id);
    }
    return Promise.resolve({ ok: true, status: 204 });
  }
  if (target === '/api/auth/status') {
    return Promise.resolve({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ enabled: false, authorized: true }),
    });
  }
  if (target === '/api/links' && opts.method === 'POST') {
    const body = JSON.parse(opts.body);
    const parsed = new URL(body.url);
    const created = {
      id: String(nextLinkSeq++).padStart(16, 'a'),
      url: parsed.href,
      host: parsed.host,
      createdAt: new Date().toISOString(),
    };
    linkState = [created, ...linkState];
    return Promise.resolve({
      ok: true,
      status: 201,
      json: () => Promise.resolve(created),
    });
  }
  if (target === '/api/links') {
    return Promise.resolve({
      ok: true,
      status: 200,
      json: () => Promise.resolve(linkState),
    });
  }
  return Promise.resolve({
    ok: true,
    status: 200,
    json: () => Promise.resolve(fixtures),
  });
};

window.XMLHttpRequest = class {
  constructor() {
    this.upload = { addEventListener() {} };
  }

  open() {}

  addEventListener() {}

  send(formData) {
    sentForms.push(formData);
  }
};

window.eval(appJs);

await new Promise((resolve) => window.setTimeout(resolve, 50));

const list = window.document.getElementById('file-list');
assert.equal(list.children.length, 2, 'renders one list item per file');

const firstItem = list.children[0];
assert.ok(firstItem.querySelector('img.file-thumb'), 'image file renders a thumbnail');
assert.ok(firstItem.querySelector('.file-name').textContent, 'photo.png');
assert.ok(/2 KB/.test(firstItem.textContent), 'shows formatted size');
assert.ok(/min ago/.test(firstItem.textContent), 'shows relative time');

const secondItem = list.children[1];
assert.ok(secondItem.querySelector('.type-icon .bi-file-earmark-pdf'), 'pdf renders type icon');

const emptyState = window.document.getElementById('empty-state');
assert.ok(emptyState.classList.contains('d-none'), 'empty state hidden when files exist');

const refreshBtn = window.document.getElementById('refresh-btn');
const fetchCountBeforeRefresh = fetchedUrls.filter((u) => u === '/api/files').length;
refreshBtn.click();
await new Promise((resolve) => window.setTimeout(resolve, 50));
assert.ok(
  fetchedUrls.filter((u) => u === '/api/files').length > fetchCountBeforeRefresh,
  'refresh button re-fetches the file list'
);

const fetchCountBeforeSse = fetchedUrls.filter((u) => u === '/api/files').length;
assert.ok(
  sseHandlers.has('files-changed'),
  'app subscribes to SSE files-changed events'
);
sseHandlers.get('files-changed')();
await new Promise((resolve) => window.setTimeout(resolve, 50));
assert.ok(
  fetchedUrls.filter((u) => u === '/api/files').length > fetchCountBeforeSse,
  'SSE files-changed event triggers a list refresh'
);

firstItem.querySelector('button.file-item-btn').click();
assert.equal(modalShown, 1, 'clicking a file opens the modal');
assert.equal(
  window.document.getElementById('file-modal-title').textContent,
  'photo.png',
  'modal title is the file name'
);
assert.ok(
  !window.document.getElementById('preview-wrap').classList.contains('d-none'),
  'image preview is visible for images'
);
assert.equal(
  window.document.getElementById('download-btn').getAttribute('href'),
  '/api/files/aaaa1111bbbb2222?download=1',
  'download button points at the download endpoint'
);
assert.equal(
  window.document.getElementById('preview-download-btn').getAttribute('href'),
  '/api/files/aaaa1111bbbb2222?download=1',
  'overlay download button points at the download endpoint'
);

secondItem.querySelector('button.file-item-btn').click();
assert.equal(modalShown, 2, 'clicking a second file reopens the modal');
assert.ok(
  window.document.getElementById('preview-wrap').classList.contains('d-none'),
  'image preview hidden for non-images'
);
assert.ok(
  !window.document.getElementById('preview-placeholder').classList.contains('d-none'),
  'placeholder shown for non-images'
);
assert.ok(
  window.document.getElementById('placeholder-icon').classList.contains('bi-file-earmark-pdf'),
  'placeholder uses the type icon'
);

const prevBtn = window.document.getElementById('prev-file-btn');
const nextBtn = window.document.getElementById('next-file-btn');
assert.ok(!prevBtn.disabled, 'previous enabled when a newer file exists');
assert.ok(nextBtn.disabled, 'next disabled on the oldest file');

prevBtn.click();
assert.equal(
  window.document.getElementById('file-modal-title').textContent,
  'photo.png',
  'previous navigates to the newer file'
);
assert.ok(prevBtn.disabled, 'previous disabled on the newest file');
assert.ok(!nextBtn.disabled, 'next enabled when an older file exists');
assert.equal(
  window.document.getElementById('download-btn').getAttribute('href'),
  '/api/files/aaaa1111bbbb2222?download=1',
  'download link follows navigation'
);
assert.ok(
  !window.document.getElementById('preview-wrap').classList.contains('d-none'),
  'image preview shown after navigating to an image'
);

nextBtn.click();
assert.equal(
  window.document.getElementById('file-modal-title').textContent,
  'report.pdf',
  'next navigates back to the older file'
);

assert.ok(
  list.children[0].querySelector('button.file-delete-btn'),
  'each list item has a delete button'
);

const listDeleteBtn = list.children[0].querySelector('button.file-delete-btn');
listDeleteBtn.click();
await new Promise((resolve) => window.setTimeout(resolve, 50));
assert.equal(
  deleteCalled,
  '/api/files/aaaa1111bbbb2222',
  'list delete button issues a DELETE request for that file'
);
assert.equal(list.children.length, 1, 'deleted file is removed from the list');

const remainingItem = list.children[0];
assert.equal(
  remainingItem.querySelector('.file-name').textContent,
  'report.pdf',
  'the remaining file is still listed'
);

remainingItem.querySelector('button.file-item-btn').click();
assert.equal(modalShown, 3, 'remaining file still opens in the modal');
window.document.getElementById('delete-btn').click();
await new Promise((resolve) => window.setTimeout(resolve, 50));
assert.equal(
  deleteCalled,
  '/api/files/cccc3333dddd4444',
  'modal delete button issues a DELETE request for the open file'
);
assert.equal(modalHidden, 1, 'modal closes after deleting the open file');
assert.equal(list.children.length, 0, 'list is empty after deleting the last file');
assert.ok(
  !window.document.getElementById('empty-state').classList.contains('d-none'),
  'empty state is shown after the last file is deleted'
);

const pastedFile = new window.File(['pasted-bytes'], 'pasted.png', { type: 'image/png' });
const pasteEvent = new window.Event('paste', { bubbles: true, cancelable: true });
Object.defineProperty(pasteEvent, 'clipboardData', {
  value: { files: [pastedFile], getData: () => '' },
});
window.document.dispatchEvent(pasteEvent);
await new Promise((resolve) => window.setTimeout(resolve, 50));
assert.equal(sentForms.length, 1, 'pasting a file triggers an upload');
const [pasteForm] = sentForms;
assert.ok(pasteForm.has('files'), 'pasted file is added to the upload form');
assert.equal(pasteForm.get('files').name, 'pasted.png', 'pasted file keeps its name');

// --- Tabs & Links UI ---
const filesTab = window.document.getElementById('files-tab');
const linksTab = window.document.getElementById('links-tab');
const filesPanel = window.document.getElementById('files-panel');
const linksPanel = window.document.getElementById('links-panel');
const linkList = window.document.getElementById('link-list');
const linksEmptyState = window.document.getElementById('links-empty-state');

assert.equal(window.document.getElementById('files-count').textContent, '0', 'files count matches current list');
assert.equal(window.document.getElementById('links-count').textContent, '1', 'links count matches initial fixtures');
assert.equal(filesTab.getAttribute('aria-selected'), 'true', 'files tab is initially selected');
assert.equal(linksTab.getAttribute('aria-selected'), 'false', 'links tab is initially unselected');
assert.ok(!filesPanel.hasAttribute('hidden'), 'files panel is initially visible');
assert.ok(linksPanel.hasAttribute('hidden'), 'links panel is initially hidden');

// Switch to Links tab with keyboard arrow navigation
filesTab.focus();
filesTab.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
assert.equal(linksTab.getAttribute('aria-selected'), 'true', 'ArrowRight selects links tab');
assert.equal(filesTab.getAttribute('aria-selected'), 'false', 'ArrowRight deselects files tab');
assert.ok(!linksPanel.hasAttribute('hidden'), 'links panel becomes visible');
assert.ok(filesPanel.hasAttribute('hidden'), 'files panel becomes hidden');

// Verify rendered link row
assert.equal(linkList.children.length, 1, 'renders one row per link');
const firstLinkAnchor = linkList.children[0].querySelector('a.link-item-anchor');
assert.equal(firstLinkAnchor.getAttribute('href'), 'https://example.com/guide?ref=lan');
assert.equal(firstLinkAnchor.getAttribute('target'), '_blank');
assert.equal(firstLinkAnchor.getAttribute('rel'), 'noopener noreferrer');

// Copy button
const copyBtn = linkList.children[0].querySelector('button.link-copy-btn');
copyBtn.click();
await new Promise((resolve) => window.setTimeout(resolve, 20));
assert.deepEqual(copiedTexts, ['https://example.com/guide?ref=lan'], 'copy button writes link URL to clipboard');
assert.ok(copyBtn.hasAttribute('data-copied'), 'copy button indicates copied state');
assert.match(window.document.getElementById('copy-status').textContent, /^Copied/, 'copy status live region updates');

// Switch back with ArrowLeft
linksTab.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }));
assert.equal(filesTab.getAttribute('aria-selected'), 'true', 'ArrowLeft selects files tab');

// Submit invalid URL in form
const linkForm = window.document.getElementById('link-form');
const linkInput = window.document.getElementById('link-input');
linkInput.value = 'not a url';
linkForm.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
await new Promise((resolve) => window.setTimeout(resolve, 20));
assert.equal(linkInput.getAttribute('aria-invalid'), 'true', 'invalid URL sets aria-invalid on link input');
assert.equal(linkList.children.length, 1, 'invalid URL is not submitted');

// Submit bare hostname in form (should normalize to https:// and switch to Links tab)
linkInput.value = 'docs.example.org/start';
linkForm.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
await new Promise((resolve) => window.setTimeout(resolve, 50));
assert.equal(linkInput.value, '', 'link input clears after successful submit');
assert.equal(linksTab.getAttribute('aria-selected'), 'true', 'submitting a link activates links tab');
assert.equal(linkList.children.length, 2, 'newly submitted link appears in list');
assert.equal(window.document.getElementById('links-count').textContent, '2', 'links count badge updates');

// Global paste of non-URL text should be ignored
const textPasteEvent = new window.Event('paste', { bubbles: true, cancelable: true });
Object.defineProperty(textPasteEvent, 'clipboardData', {
  value: { files: [], getData: (type) => (type === 'text/plain' ? 'hello world' : '') },
});
window.document.dispatchEvent(textPasteEvent);
await new Promise((resolve) => window.setTimeout(resolve, 20));
assert.equal(linkList.children.length, 2, 'pasting plain text does not add a link');

// Paste inside #link-input should not auto-submit via global paste handler
const inputPasteEvent = new window.Event('paste', { bubbles: true, cancelable: true });
Object.defineProperty(inputPasteEvent, 'clipboardData', {
  value: { files: [], getData: (type) => (type === 'text/plain' ? 'https://ignored-in-input.example/' : '') },
});
linkInput.dispatchEvent(inputPasteEvent);
await new Promise((resolve) => window.setTimeout(resolve, 20));
assert.equal(linkList.children.length, 2, 'pasting inside link input does not double-trigger global paste');

// Global paste of valid URL adds a link
const urlPasteEvent = new window.Event('paste', { bubbles: true, cancelable: true });
Object.defineProperty(urlPasteEvent, 'clipboardData', {
  value: { files: [], getData: (type) => (type === 'text/plain' ? 'https://pasted.example.com/item' : '') },
});
window.document.dispatchEvent(urlPasteEvent);
await new Promise((resolve) => window.setTimeout(resolve, 50));
assert.equal(linkList.children.length, 3, 'pasting a valid URL adds a link');

// Drag-and-drop URL onto drop zone adds a link
const dropUrlEvent = new window.Event('drop', { bubbles: true, cancelable: true });
Object.defineProperty(dropUrlEvent, 'dataTransfer', {
  value: {
    files: [],
    getData: (type) => (type === 'text/uri-list' ? '# comment\nhttps://dropped.example.com/page\n' : ''),
  },
});
window.document.getElementById('drop-zone').dispatchEvent(dropUrlEvent);
await new Promise((resolve) => window.setTimeout(resolve, 50));
assert.equal(linkList.children.length, 4, 'dropping a URL adds a link');

// SSE links-changed event refreshes links
const linkFetchBeforeSse = fetchedUrls.filter((u) => u === '/api/links').length;
assert.ok(sseHandlers.has('links-changed'), 'app subscribes to SSE links-changed events');
sseHandlers.get('links-changed')();
await new Promise((resolve) => window.setTimeout(resolve, 50));
assert.ok(
  fetchedUrls.filter((u) => u === '/api/links').length > linkFetchBeforeSse,
  'SSE links-changed event triggers a links refresh'
);

// Delete all links and verify empty state
while (linkList.children.length > 0) {
  const beforeCount = linkList.children.length;
  linkList.children[0].querySelector('button.file-delete-btn').click();
  await new Promise((resolve) => window.setTimeout(resolve, 30));
  assert.equal(linkList.children.length, beforeCount - 1, 'deleting a link removes it from the list');
}
assert.ok(!linksEmptyState.classList.contains('d-none'), 'links empty state is shown when all links are deleted');
assert.equal(window.document.getElementById('links-count').textContent, '0', 'links count returns to 0');

window.close();
console.log('PASS: frontend smoke test — list rendering, refresh, modal, previews, download links, delete, paste, tabs, links');

let authed = false;
let postedPins = [];
let lockFetches = [];
const lockDom = new JSDOM(html, {
  url: 'http://localhost/',
  runScripts: 'outside-only',
  pretendToBeVisual: true,
});
const w2 = lockDom.window;

w2.bootstrap = {
  Modal: class {
    show() {}
    hide() {}
  },
};
w2.confirm = () => true;
w2.alert = () => {};
w2.XMLHttpRequest = class {
  constructor() {
    this.upload = { addEventListener() {} };
  }
  open() {}
  addEventListener() {}
  send() {}
};
w2.fetch = (url, opts = {}) => {
  lockFetches.push(String(url));
  if (String(url) === '/api/auth/status') {
    return Promise.resolve({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ enabled: true, authorized: authed }),
    });
  }
  if (String(url) === '/api/auth' && opts.method === 'POST') {
    postedPins.push(JSON.parse(opts.body).pin);
    authed = true;
    return Promise.resolve({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ enabled: true, authorized: true }),
    });
  }
  if (String(url) === '/api/links') {
    return Promise.resolve({
      ok: true,
      status: 200,
      json: () => Promise.resolve(linkFixtures),
    });
  }
  return Promise.resolve({
    ok: true,
    status: 200,
    json: () => Promise.resolve(fixtures),
  });
};
w2.eval(appJs);
await new Promise((resolve) => w2.setTimeout(resolve, 50));

const lockScreen = w2.document.getElementById('lock-screen');
assert.ok(!lockScreen.classList.contains('d-none'), 'lock screen is shown when not authorized');
assert.equal(
  w2.document.getElementById('file-list').children.length,
  0,
  'file list is not loaded while locked'
);
assert.equal(
  w2.document.getElementById('link-list').children.length,
  0,
  'link list is not loaded while locked'
);

const pinInput = w2.document.getElementById('pin-input');
pinInput.value = '4242';
w2.document
  .getElementById('pin-form')
  .dispatchEvent(new w2.Event('submit', { bubbles: true, cancelable: true }));
await new Promise((resolve) => w2.setTimeout(resolve, 50));
assert.deepEqual(postedPins, ['4242'], 'correct PIN is posted to /api/auth');
assert.ok(lockScreen.classList.contains('d-none'), 'lock screen hides after a correct PIN');
assert.equal(
  w2.document.getElementById('file-list').children.length,
  2,
  'file list loads after unlocking'
);
assert.equal(
  w2.document.getElementById('link-list').children.length,
  1,
  'link list loads after unlocking'
);
assert.ok(
  !w2.document.getElementById('lock-btn').classList.contains('d-none'),
  'lock button is shown when a PIN is configured'
);

lockDom.window.close();
console.log('PASS: frontend smoke test — PIN lock flow');
