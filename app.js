const sections = Array.from(document.querySelectorAll("[data-section]"));
const navCards = Array.from(document.querySelectorAll("[data-section-nav]"));
const topLinks = Array.from(document.querySelectorAll(".toc-card > a"));
const subLinks = Array.from(document.querySelectorAll(".toc-subnav a"));
const activeChapterLabel = document.querySelector("#activeChapterLabel");
const topbarPanelShell = document.querySelector("#topbarPanelShell");
const topbarPanels = Array.from(document.querySelectorAll("[data-topbar-panel]"));
const contentsCurtainGrid = document.querySelector("#contentsCurtainGrid");
const panelSearchResults = document.querySelector("#panelSearchResults");
const topbarShell = document.querySelector(".topbar-shell");
const topbarBrandMark = document.querySelector(".topbar-brand img");
const snapshotBand = document.querySelector(".snapshot-band");
const workspace = document.querySelector(".workspace");
const notesPanel = document.querySelector("#notesPanel");
const profilePanel = document.querySelector("#profilePanel");
const fullscreenButton = document.querySelector("#toggleFullscreenButton");
const topbarButtons = {
  contents: document.querySelector("#toggleContentsPanel"),
  notes: document.querySelector("#toggleNotesPanel"),
  search: document.querySelector("#toggleSearchPanel"),
  help: document.querySelector("#toggleHelpPanel"),
  profile: document.querySelector("#toggleProfilePanel"),
  tools: document.querySelector("#toggleToolsPanel"),
};

const storageKeys = {
  comments: "formicor-comments",
  collapsed: "formicor-collapsed",
  drafts: "formicor-drafts",
  bookmark: "formicor-bookmark",
  users: "formicor-users",
  session: "formicor-session",
  nda: "formicor-nda",
};

const persistentDbName = "formicor-portal-db";
const persistentStoreName = "kv";

const defaultUsers = [
  {
    username: "admin",
    displayName: "FORMICOR Admin",
    pin: "2026",
    role: "admin",
  },
];

let openTopbarPanel = null;
let readAloudUtterance = null;
let interstitialVideoPaused = false;
let activeSpeechSectionKey = null;
let activeSpeechButton = null;
let speechWordSpans = [];
let speechWordStarts = [];
let activeSpeechWordIndex = -1;
const memoryStorage = new Map();
let users = loadUsers();
let storedComments = readStorage(storageKeys.comments, {});
let storedCollapsed = readStorage(storageKeys.collapsed, {});
let storedDrafts = readStorage(storageKeys.drafts, {});
let storedBookmark = readStorage(storageKeys.bookmark, null);
let storedNda = readStorage(storageKeys.nda, {});
let currentSession = readStorage(storageKeys.session, null);
let currentUser = currentSession ? users.find((user) => user.username === currentSession.username) || null : null;
let authUi = null;
let persistentDbPromise = null;

function readStorage(key, fallback) {
  try {
    const rawValue = localStorage.getItem(key);
    if (rawValue === null) {
      return fallback;
    }
    return JSON.parse(rawValue);
  } catch {
    if (memoryStorage.has(key)) {
      return memoryStorage.get(key);
    }
    return fallback;
  }
}

function writeStorage(key, value) {
  memoryStorage.set(key, value);
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore and fall through to IndexedDB persistence.
  }
  persistValue(key, value);
}

function openPersistentDb() {
  if (!("indexedDB" in window)) {
    return Promise.resolve(null);
  }

  if (persistentDbPromise) {
    return persistentDbPromise;
  }

  persistentDbPromise = new Promise((resolve) => {
    const request = window.indexedDB.open(persistentDbName, 1);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(persistentStoreName)) {
        db.createObjectStore(persistentStoreName);
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
  });

  return persistentDbPromise;
}

async function persistValue(key, value) {
  const db = await openPersistentDb();
  if (!db) {
    return;
  }

  await new Promise((resolve) => {
    const tx = db.transaction(persistentStoreName, "readwrite");
    tx.objectStore(persistentStoreName).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
    tx.onabort = () => resolve();
  });
}

async function deletePersistedValue(key) {
  const db = await openPersistentDb();
  if (!db) {
    return;
  }

  await new Promise((resolve) => {
    const tx = db.transaction(persistentStoreName, "readwrite");
    tx.objectStore(persistentStoreName).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
    tx.onabort = () => resolve();
  });
}

async function readPersistedValue(key) {
  const db = await openPersistentDb();
  if (!db) {
    return undefined;
  }

  return new Promise((resolve) => {
    const tx = db.transaction(persistentStoreName, "readonly");
    const request = tx.objectStore(persistentStoreName).get(key);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(undefined);
  });
}

function loadUsers() {
  const savedUsers = readStorage(storageKeys.users, []);
  if (Array.isArray(savedUsers) && savedUsers.length > 0) {
    return savedUsers;
  }
  writeStorage(storageKeys.users, defaultUsers);
  return [...defaultUsers];
}

function saveUsers() {
  writeStorage(storageKeys.users, users);
}

function saveComments() {
  writeStorage(storageKeys.comments, storedComments);
}

function saveCollapsed() {
  writeStorage(storageKeys.collapsed, storedCollapsed);
}

function saveDrafts() {
  writeStorage(storageKeys.drafts, storedDrafts);
}

function saveBookmark() {
  writeStorage(storageKeys.bookmark, storedBookmark);
}

function saveSession() {
  if (!currentSession) {
    memoryStorage.delete(storageKeys.session);
    try {
      localStorage.removeItem(storageKeys.session);
    } catch {
      // Ignore and still clear IndexedDB.
    }
    deletePersistedValue(storageKeys.session);
    return;
  }
  writeStorage(storageKeys.session, currentSession);
}

function saveNda() {
  writeStorage(storageKeys.nda, storedNda);
}

async function hydratePersistentState() {
  const [persistedDrafts, persistedBookmark, persistedUsers, persistedComments, persistedCollapsed, persistedNda, persistedSession] = await Promise.all([
    readPersistedValue(storageKeys.drafts),
    readPersistedValue(storageKeys.bookmark),
    readPersistedValue(storageKeys.users),
    readPersistedValue(storageKeys.comments),
    readPersistedValue(storageKeys.collapsed),
    readPersistedValue(storageKeys.nda),
    readPersistedValue(storageKeys.session),
  ]);

  if (Array.isArray(persistedUsers) && persistedUsers.length > 0) {
    users = persistedUsers;
  }

  if (persistedComments && typeof persistedComments === "object") {
    storedComments = persistedComments;
  }

  if (persistedCollapsed && typeof persistedCollapsed === "object") {
    storedCollapsed = persistedCollapsed;
  }

  if (persistedDrafts && typeof persistedDrafts === "object") {
    storedDrafts = persistedDrafts;
  }

  if (persistedBookmark && typeof persistedBookmark === "object") {
    storedBookmark = persistedBookmark;
  }

  if (persistedNda && typeof persistedNda === "object") {
    storedNda = persistedNda;
  }

  if (persistedSession && typeof persistedSession === "object") {
    currentSession = persistedSession;
  }

  currentUser = currentSession ? users.find((user) => user.username === currentSession.username) || null : null;
}

function getSectionKey(section) {
  return section.id || section.querySelector("h2")?.textContent?.trim() || "";
}

function getSectionTitle(section) {
  return section.querySelector("h2")?.textContent?.trim() || "";
}

function getCommentKey(section) {
  return section.querySelector("[data-comment-panel]")?.dataset.commentPanel || getSectionTitle(section).replace(/^\d+\.\s*/, "");
}

function isAdmin() {
  return currentUser?.role === "admin";
}

function getFieldKey(element) {
  const section = element.closest("[data-section]");
  const sectionKey = getSectionKey(section);
  const card = element.closest(".question-card");
  if (card?.id) {
    return card.id;
  }
  return `${sectionKey}::intro`;
}

function renderReadOnlyText(value, fieldKey = "field") {
  let wordIndex = 0;
  return String(value || "")
    .split(/\n{2,}/)
    .map((paragraph) => {
      const lines = paragraph.split(/\n/);
      const lineHtml = lines
        .map((line) =>
          line
            .split(/(\s+)/)
            .map((token) => {
              if (!token) {
                return "";
              }
              if (/^\s+$/.test(token)) {
                return token.replace(/ /g, "&nbsp;");
              }
              const safeToken = token
                .replace(/&/g, "&amp;")
                .replace(/</g, "&lt;")
                .replace(/>/g, "&gt;")
                .replace(/"/g, "&quot;");
              const span = `<span class="tts-word" data-tts-key="${fieldKey}" data-tts-index="${wordIndex}">${safeToken}</span>`;
              wordIndex += 1;
              return span;
            })
            .join(""),
        )
        .join("<br />");
      return `<p>${lineHtml}</p>`;
    })
    .join("");
}

function getFirstName(name) {
  return String(name || "").trim().split(/\s+/)[0] || "Profile";
}

function getActiveUserNda() {
  if (!currentUser) {
    return null;
  }
  return storedNda[currentUser.username] || null;
}

function getCurrentBookmark() {
  if (!storedBookmark || storedBookmark.username !== currentUser?.username) {
    return null;
  }
  return storedBookmark;
}

function showTopbarPanel(panelName) {
  if (!document.body.classList.contains("is-portal-unlocked")) {
    return;
  }

  openTopbarPanel = openTopbarPanel === panelName ? null : panelName;

  if (topbarPanelShell) {
    topbarPanelShell.hidden = openTopbarPanel === null;
  }

  syncTopbarSurface();

  topbarPanels.forEach((panel) => {
    panel.hidden = panel.dataset.topbarPanel !== openTopbarPanel;
  });

  Object.entries(topbarButtons).forEach(([name, button]) => {
    button?.classList.toggle("is-active", name === openTopbarPanel);
    button?.setAttribute("aria-expanded", String(name === openTopbarPanel));
  });
}

function syncTopbarSurface() {
  if (!topbarShell) {
    return;
  }

  topbarShell.classList.remove("is-transparent", "is-canvas", "is-glossy", "is-surface", "is-panel-open");
  topbarShell.style.removeProperty("--topbar-surface");

  if (openTopbarPanel !== null) {
    topbarShell.classList.add("is-panel-open", "is-canvas");
    return;
  }

  if (window.scrollY <= 1) {
    topbarShell.classList.add("is-transparent");
    return;
  }

  const snapshotTop = snapshotBand?.getBoundingClientRect().top ?? Number.POSITIVE_INFINITY;
  const topbarBottom = topbarShell.getBoundingClientRect().bottom;

  if (snapshotTop > topbarBottom) {
    topbarShell.classList.add(window.scrollY <= 8 ? "is-transparent" : "is-glossy");
    return;
  }

  const probeY = Math.min(window.innerHeight - 1, Math.max(0, Math.round(topbarShell.getBoundingClientRect().bottom + 12)));
  const probeX = Math.min(window.innerWidth - 1, Math.max(0, Math.round(window.innerWidth / 2)));
  const probeElement = document.elementFromPoint(probeX, probeY);
  const surfaceSection = probeElement?.closest(".hero-cinematic, .snapshot-band, .interstitial-media, .hero-card, .collab-panel, .framework-stage");

  if (!surfaceSection) {
    if (window.scrollY > 40) {
      topbarShell.classList.add("is-surface");
      topbarShell.style.setProperty("--topbar-surface", "#fffefb");
    } else {
      topbarShell.classList.add("is-transparent");
    }
    return;
  }

  if (surfaceSection.classList.contains("hero-cinematic")) {
    topbarShell.classList.add(window.scrollY <= 8 ? "is-transparent" : "is-glossy");
    return;
  }

  if (surfaceSection.classList.contains("interstitial-media")) {
    topbarShell.classList.add("is-glossy");
    return;
  }

  const surfaceColor = surfaceSection.dataset.topbarSurface || "#fffefb";
  topbarShell.classList.add("is-surface");
  topbarShell.style.setProperty("--topbar-surface", surfaceColor);
}

function syncSnapshotAlignment() {
  if (!topbarBrandMark) {
    return;
  }

  const markRect = topbarBrandMark.getBoundingClientRect();
  const markLeft = Math.max(0, markRect.left);

  document.documentElement.style.setProperty("--snapshot-align-left", `${markLeft}px`);
}

function allVisibleSectionsCollapsed() {
  const visibleSections = sections.filter((section) => !section.classList.contains("is-hidden"));
  if (!visibleSections.length) {
    return false;
  }
  return visibleSections.every((section) => section.classList.contains("is-collapsed"));
}

function toggleFullscreenMode() {
  const shouldExpand = allVisibleSectionsCollapsed();
  setAllSectionsCollapsed(!shouldExpand);
}

function updateFullscreenButtonState() {
  if (!fullscreenButton) {
    return;
  }

  const isCollapsed = allVisibleSectionsCollapsed();
  fullscreenButton.textContent = isCollapsed ? "Expand" : "Collapse";
  fullscreenButton.setAttribute("aria-label", isCollapsed ? "Expand sections" : "Collapse sections");
  fullscreenButton.setAttribute("title", isCollapsed ? "Expand sections" : "Collapse sections");
}

function cancelReadAloud() {
  if (!("speechSynthesis" in window)) {
    return;
  }
  window.speechSynthesis.cancel();
  readAloudUtterance = null;
  activeSpeechSectionKey = null;
  activeSpeechButton = null;
  clearSpeechHighlights();
  updateSectionListenButtons();
}

function clearSpeechHighlights() {
  speechWordSpans.forEach((span) => span.classList.remove("is-speaking"));
  speechWordSpans = [];
  speechWordStarts = [];
  activeSpeechWordIndex = -1;
}

function setActiveSpeechWord(index) {
  if (index === activeSpeechWordIndex || index < 0 || index >= speechWordSpans.length) {
    return;
  }
  if (activeSpeechWordIndex >= 0 && speechWordSpans[activeSpeechWordIndex]) {
    speechWordSpans[activeSpeechWordIndex].classList.remove("is-speaking");
  }
  activeSpeechWordIndex = index;
  const span = speechWordSpans[index];
  span?.classList.add("is-speaking");
  span?.scrollIntoView({ block: "nearest", inline: "nearest" });
}

function getWordIndexForChar(charIndex) {
  if (!speechWordStarts.length) {
    return -1;
  }
  for (let index = speechWordStarts.length - 1; index >= 0; index -= 1) {
    if (charIndex >= speechWordStarts[index]) {
      return index;
    }
  }
  return 0;
}

function updateSectionListenButtons() {
  document.querySelectorAll("[data-listen-section]").forEach((button) => {
    const isActive = button.dataset.listenSection === activeSpeechSectionKey;
    const isPaused = isActive && window.speechSynthesis?.paused;
    const iconType = isPaused ? "play" : isActive ? "pause" : "listen";
    button.innerHTML = iconGlyph(iconType);
    button.classList.toggle("is-active-listen", isActive);
    button.setAttribute("aria-label", isPaused ? "Resume section audio" : isActive ? "Pause section audio" : "Listen to section");
    button.setAttribute("title", isPaused ? "Resume" : isActive ? "Pause" : "Listen");
  });
}

function speakText(text, options = {}) {
  if (!("speechSynthesis" in window)) {
    return;
  }

  const normalized = String(text || "").replace(/\s+/g, " ").trim();
  if (!normalized) {
    return;
  }

  cancelReadAloud();
  readAloudUtterance = new SpeechSynthesisUtterance(normalized.slice(0, 12000));
  readAloudUtterance.rate = 0.92;
  readAloudUtterance.pitch = 1;
  activeSpeechSectionKey = options.sectionKey || null;
  activeSpeechButton = options.button || null;
  speechWordSpans = options.wordSpans || [];
  speechWordStarts = options.wordStarts || [];
  activeSpeechWordIndex = -1;
  updateSectionListenButtons();
  if (speechWordSpans.length) {
    setActiveSpeechWord(0);
  }
  readAloudUtterance.onboundary = (event) => {
    if (event.name && event.name !== "word") {
      return;
    }
    const wordIndex = getWordIndexForChar(event.charIndex);
    setActiveSpeechWord(wordIndex);
  };
  readAloudUtterance.onend = () => {
    activeSpeechSectionKey = null;
    activeSpeechButton = null;
    clearSpeechHighlights();
    updateSectionListenButtons();
  };
  readAloudUtterance.onerror = () => {
    activeSpeechSectionKey = null;
    activeSpeechButton = null;
    clearSpeechHighlights();
    updateSectionListenButtons();
  };
  window.speechSynthesis.speak(readAloudUtterance);
}

function readCurrentPlanAloud() {
  const visibleText = sections
    .filter((section) => !section.classList.contains("is-hidden") && !section.classList.contains("is-collapsed"))
    .map((section) => section.innerText.replace(/\s+/g, " ").trim())
    .join(". ");

  speakText(visibleText);
}

function readSectionAloud(section) {
  if (!section) {
    return;
  }

  const sectionKey = getSectionKey(section);
  const triggerButton = section.querySelector(`[data-listen-section="${sectionKey}"]`);

  if (activeSpeechSectionKey === sectionKey && window.speechSynthesis.speaking) {
    if (window.speechSynthesis.paused) {
      window.speechSynthesis.resume();
      updateSectionListenButtons();
      return;
    }
    window.speechSynthesis.pause();
    updateSectionListenButtons();
    return;
  }

  const viewerWords = Array.from(section.querySelectorAll(".viewer-field-read .tts-word"));
  if (document.body.classList.contains("viewer-mode") && viewerWords.length) {
    const words = viewerWords.map((span) => span.textContent.trim()).filter(Boolean);
    const starts = [];
    let cursor = 0;
    words.forEach((word, index) => {
      starts[index] = cursor;
      cursor += word.length + 1;
    });
    speakText(words.join(" "), {
      sectionKey,
      button: triggerButton,
      wordSpans: viewerWords,
      wordStarts: starts,
    });
    return;
  }

  speakText(section.innerText, {
    sectionKey,
    button: triggerButton,
  });
}

function scrollSnapshot(direction) {
  const rail = document.querySelector(".snapshot-rail");
  if (!rail) {
    return;
  }

  const amount = Math.min(rail.clientWidth * 0.82, 620);
  rail.scrollBy({
    left: direction === "left" ? -amount : amount,
    behavior: "smooth",
  });
}

function toggleInterstitialVideo() {
  const video = document.querySelector(".interstitial-video");
  const button = document.querySelector("#toggleInterstitialVideo");
  if (!video) {
    return;
  }

  if (video.paused) {
    video.play().catch(() => {});
    interstitialVideoPaused = false;
    if (button) {
      button.textContent = "II";
      button.setAttribute("aria-label", "Pause video");
    }
    return;
  }

  video.pause();
  interstitialVideoPaused = true;
  if (button) {
    button.textContent = "▶";
    button.setAttribute("aria-label", "Play video");
  }
}

function focusSectionNotes(sectionName) {
  const textarea = document.querySelector(`[data-comment="${sectionName}"]`);
  if (!textarea) {
    return;
  }

  const section = textarea.closest("[data-section]");
  section?.scrollIntoView({ behavior: "smooth", block: "start" });
  window.setTimeout(() => textarea.focus(), 320);
}

function buildCommentPanels() {
  document.querySelectorAll("[data-comment-panel]").forEach((panel) => {
    const sectionName = panel.dataset.commentPanel;
    const textareaId = `comment-${sectionName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
    panel.innerHTML = `
      <div class="comment-head">
        <div>
          <h3>Notes</h3>
          <p>Attach reader notes, diligence observations, investor questions, or drafting feedback to this chapter.</p>
        </div>
        <span class="saved-pill" data-saved-pill="${sectionName}">Saved</span>
      </div>
      <textarea id="${textareaId}" data-comment="${sectionName}" placeholder="Write a note for this chapter..."></textarea>
    `;

    const textarea = panel.querySelector("textarea");
    const savedPill = panel.querySelector("[data-saved-pill]");
    textarea.value = storedComments[sectionName] || "";
    savedPill.classList.toggle("is-visible", textarea.value.trim() !== "");

    textarea.addEventListener("input", () => {
      storedComments[sectionName] = textarea.value;
      saveComments();
      savedPill.classList.toggle("is-visible", textarea.value.trim() !== "");
      renderNotesPanel();
    });
  });
}

function removeLegacyCompleteButtons() {
  document.querySelectorAll(".complete-button").forEach((button) => button.remove());
}

function buildEditableFields() {
  document.querySelectorAll(".intro-box, .content-box").forEach((box) => {
    const fieldKey = getFieldKey(box);
    const originalValue = box.dataset.originalText || box.innerText.trim();
    if (!box.dataset.originalText) {
      box.dataset.originalText = originalValue;
    }
    const currentValue = storedDrafts[fieldKey] ?? originalValue;
    const shell = document.createElement("div");
    shell.className = "editor-field-shell";
    shell.dataset.fieldKey = fieldKey;
    shell.dataset.originalText = originalValue;

    if (isAdmin()) {
      shell.innerHTML = `
        <textarea class="editor-field-input" data-editor-field="${fieldKey}" placeholder="Enter strategic analysis...">${currentValue}</textarea>
      `;
      const textarea = shell.querySelector("textarea");
      textarea.addEventListener("input", () => {
        storedDrafts[fieldKey] = textarea.value;
        saveDrafts();
      });
    } else {
      shell.innerHTML = `
        <div class="viewer-field-read">${renderReadOnlyText(currentValue, fieldKey)}</div>
      `;
    }

    box.replaceWith(shell);
  });
}

function refreshEditableFields() {
  document.querySelectorAll(".editor-field-shell").forEach((shell) => {
    const fieldKey = shell.dataset.fieldKey;
    const originalValue = shell.dataset.originalText || "";
    const currentValue = storedDrafts[fieldKey] ?? originalValue;
    if (isAdmin()) {
      shell.innerHTML = `<textarea class="editor-field-input" data-editor-field="${fieldKey}" placeholder="Enter strategic analysis...">${currentValue}</textarea>`;
      const textarea = shell.querySelector("textarea");
      textarea.addEventListener("input", () => {
        storedDrafts[fieldKey] = textarea.value;
        saveDrafts();
      });
    } else {
      shell.innerHTML = `<div class="viewer-field-read">${renderReadOnlyText(currentValue, fieldKey)}</div>`;
    }
  });
}

function buildQuestionControls() {
  document.querySelectorAll(".question-card").forEach((card) => {
    if (card.querySelector(".question-head")) {
      return;
    }

    const heading = card.querySelector("h3");
    if (!heading) {
      return;
    }

    const fieldKey = getFieldKey(card.querySelector(".editor-field-shell, .content-box, .intro-box") || card);
    const wrapper = document.createElement("div");
    wrapper.className = "question-head";
    const actions = document.createElement("div");
    actions.className = "question-actions";

    const titleHolder = document.createElement("div");
    heading.replaceWith(wrapper);
    titleHolder.appendChild(heading);
    wrapper.appendChild(titleHolder);
    wrapper.appendChild(actions);

    const section = card.closest("[data-section]");

    const listenButton = document.createElement("button");
    listenButton.type = "button";
    listenButton.className = "toggle-button toggle-button-icon";
    listenButton.title = "Listen to section";
    listenButton.setAttribute("aria-label", "Listen to section");
    listenButton.innerHTML = iconGlyph("listen");
    listenButton.addEventListener("click", () => readSectionAloud(section));
    listenButton.addEventListener("mouseenter", () => {
      if (getSectionKey(section) !== activeSpeechSectionKey) {
        listenButton.innerHTML = iconGlyph("play");
      }
    });
    listenButton.addEventListener("mouseleave", () => {
      updateSectionListenButtons();
    });
    actions.appendChild(listenButton);

    const bookmarkButton = document.createElement("button");
    bookmarkButton.type = "button";
    bookmarkButton.className = "toggle-button toggle-button-icon";
    bookmarkButton.dataset.bookmarkKey = fieldKey;
    bookmarkButton.title = "Bookmark here";
    bookmarkButton.setAttribute("aria-label", "Bookmark here");
    bookmarkButton.innerHTML = iconGlyph("bookmark");
    bookmarkButton.addEventListener("click", () => {
      const current = getCurrentBookmark();
      if (current?.fieldKey === fieldKey) {
        storedBookmark = null;
      } else {
        storedBookmark = {
          username: currentUser?.username || "",
          fieldKey,
          cardId: card.id || "",
          sectionId: section?.id || "",
        };
      }
      saveBookmark();
      hydrateBookmarks();
    });
    actions.appendChild(bookmarkButton);

    const badge = document.createElement("span");
    badge.className = "bookmark-badge";
    badge.textContent = "1";
    badge.hidden = true;
    actions.appendChild(badge);
  });
}

function hydrateBookmarks() {
  const current = getCurrentBookmark();
  document.querySelectorAll("[data-bookmark-key]").forEach((button) => {
    const active = Boolean(current && button.dataset.bookmarkKey === current.fieldKey);
    button.classList.toggle("is-active-bookmark", active);
    const badge = button.parentElement?.querySelector(".bookmark-badge");
    if (badge) {
      badge.hidden = !active;
    }
  });
}

function resumeBookmark() {
  const current = getCurrentBookmark();
  if (!current) {
    return;
  }
  const target = document.getElementById(current.cardId) || document.getElementById(current.sectionId);
  target?.scrollIntoView({ behavior: "smooth", block: "start" });
}

function iconGlyph(type) {
  if (type === "bookmark") {
    return `
      <span class="icon-pill-svg" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none">
          <path
            d="M7 4.75h10a1.25 1.25 0 0 1 1.25 1.25v13.18a.35.35 0 0 1-.58.26L12 15.02l-5.67 4.42a.35.35 0 0 1-.58-.26V6A1.25 1.25 0 0 1 7 4.75Z"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linejoin="round"
          />
        </svg>
      </span>
    `;
  }
  if (type === "collapse") {
    return `
      <span class="icon-pill-svg icon-pill-chevron" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none">
          <path
            d="m9 6.75 6 5.25L9 17.25"
            transform="rotate(-90 12 12)"
            stroke="currentColor"
            stroke-width="1.95"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </span>
    `;
  }
  if (type === "listen") {
    return `
      <span class="icon-pill-svg" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none">
          <path
            d="M5.75 10.25h3.45L13.75 6v12l-4.55-4.25H5.75A1.25 1.25 0 0 1 4.5 12.5v-1A1.25 1.25 0 0 1 5.75 10.25Z"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linejoin="round"
          />
          <path
            d="M16.5 9.2c1.05.78 1.75 2.02 1.75 3.3s-.7 2.52-1.75 3.3"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
          />
        </svg>
      </span>
    `;
  }
  if (type === "play") {
    return `
      <span class="icon-pill-svg" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none">
          <path
            d="M9 7.25v9.5a.45.45 0 0 0 .7.38l7.1-4.74a.45.45 0 0 0 0-.78L9.7 6.87a.45.45 0 0 0-.7.38Z"
            fill="currentColor"
          />
        </svg>
      </span>
    `;
  }
  if (type === "pause") {
    return `
      <span class="icon-pill-svg" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none">
          <rect x="7.25" y="6.75" width="3.25" height="10.5" rx="0.8" fill="currentColor" />
          <rect x="13.5" y="6.75" width="3.25" height="10.5" rx="0.8" fill="currentColor" />
        </svg>
      </span>
    `;
  }
  return `
    <span class="icon-pill-svg" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none">
        <path
          d="M7 5.25h8.6L19 8.65v9.1A1.25 1.25 0 0 1 17.75 19H7A1.25 1.25 0 0 1 5.75 17.75V6.5A1.25 1.25 0 0 1 7 5.25Z"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linejoin="round"
        />
        <path d="M15.6 5.4v3.05H18.7" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" />
        <path d="M9 11.25h6M9 14.5h4.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
      </svg>
    </span>
  `;
}

function buildSectionControls() {
  document.querySelectorAll(".section-head").forEach((head) => {
    const section = head.closest("[data-section]");
    if (!section || head.querySelector(".section-controls")) {
      return;
    }

    const sectionKey = getSectionKey(section);
    const sectionTitle = getSectionTitle(section);
    const commentKey = getCommentKey(section);
    const controls = document.createElement("div");
    controls.className = "section-controls";

    const collapseButton = document.createElement("button");
    collapseButton.type = "button";
    collapseButton.className = "toggle-button toggle-button-icon";
    collapseButton.dataset.toggleSection = getSectionKey(section);
    collapseButton.title = "Collapse chapter";
    collapseButton.setAttribute("aria-label", "Collapse chapter");

    const listenButton = document.createElement("button");
    listenButton.type = "button";
    listenButton.className = "toggle-button toggle-button-icon";
    listenButton.dataset.listenSection = getSectionKey(section);
    listenButton.title = "Listen to section";
    listenButton.setAttribute("aria-label", "Listen to section");
    listenButton.innerHTML = iconGlyph("listen");

    const bookmarkButton = document.createElement("button");
    bookmarkButton.type = "button";
    bookmarkButton.className = "toggle-button toggle-button-icon";
    bookmarkButton.dataset.bookmarkKey = `section:${sectionKey}`;
    bookmarkButton.title = `Bookmark ${sectionTitle}`;
    bookmarkButton.setAttribute("aria-label", `Bookmark ${sectionTitle}`);
    bookmarkButton.innerHTML = iconGlyph("bookmark");

    const notesButton = document.createElement("button");
    notesButton.type = "button";
    notesButton.className = "toggle-button toggle-button-icon";
    notesButton.dataset.notesSection = commentKey;
    notesButton.title = "Open notes";
    notesButton.setAttribute("aria-label", "Open notes");
    notesButton.innerHTML = iconGlyph("notes");

    const badge = document.createElement("span");
    badge.className = "bookmark-badge";
    badge.textContent = "1";
    badge.hidden = true;

    bookmarkButton.addEventListener("click", () => {
      const current = getCurrentBookmark();
      const fieldKey = `section:${sectionKey}`;
      if (current?.fieldKey === fieldKey) {
        storedBookmark = null;
      } else {
        storedBookmark = {
          username: currentUser?.username || "",
          fieldKey,
          cardId: section.id || "",
          sectionId: section.id || "",
        };
      }
      saveBookmark();
      hydrateBookmarks();
    });

    controls.append(collapseButton, listenButton, bookmarkButton, notesButton, badge);
    head.appendChild(controls);
  });
}

function hydrateCollapsedState() {
  document.querySelectorAll("[data-section]").forEach((section) => {
    const sectionKey = getSectionKey(section);
    const toggleButton = section.querySelector("[data-toggle-section]");
    const isCollapsed = Boolean(sectionKey && storedCollapsed[sectionKey]);

    section.classList.toggle("is-collapsed", isCollapsed);

    if (toggleButton) {
      toggleButton.innerHTML = iconGlyph("collapse");
      toggleButton.classList.toggle("is-collapsed-state", isCollapsed);
      toggleButton.setAttribute("aria-expanded", String(!isCollapsed));
      toggleButton.setAttribute("aria-label", isCollapsed ? "Expand chapter" : "Collapse chapter");
      toggleButton.setAttribute("title", isCollapsed ? "Expand chapter" : "Collapse chapter");
    }
  });
  updateFullscreenButtonState();
}

function buildChapterSurfaceDetails() {
  document.querySelectorAll("[data-section]").forEach((section, sectionIndex) => {
    const questionCards = Array.from(section.querySelectorAll(".question-card"));
    const sectionDescription = section.querySelector(".section-description")?.textContent?.trim() || "";
    const sectionHead = section.querySelector(".section-head");

    if (sectionHead && !section.querySelector(".chapter-meta")) {
      const meta = document.createElement("div");
      const detailItems = [
        `Chapter ${sectionIndex + 1}`,
        `${questionCards.length} Topics`,
        sectionDescription.length > 108 ? `${sectionDescription.slice(0, 105).trim()}...` : sectionDescription,
      ].filter(Boolean);

      meta.className = "chapter-meta";
      meta.innerHTML = detailItems.map((item) => `<span>${item}</span>`).join("");
      sectionHead.insertAdjacentElement("afterend", meta);
    }

    questionCards.forEach((card, questionIndex) => {
      card.querySelector("h3")?.setAttribute("data-question-label", `Focus ${sectionIndex + 1}.${questionIndex + 1}`);
    });
  });
}

function buildContentsCurtain() {
  if (!contentsCurtainGrid) {
    return;
  }

  contentsCurtainGrid.innerHTML = "";

  navCards.forEach((card) => {
    const column = document.createElement("div");
    const titleLink = card.querySelector(":scope > a");
    const questionLinks = Array.from(card.querySelectorAll(".toc-subnav a"));
    const titleButton = document.createElement("button");

    column.className = "contents-curtain-column";
    titleButton.type = "button";
    titleButton.className = "contents-curtain-title";
    titleButton.textContent = titleLink?.textContent?.trim() || "";
    titleButton.dataset.panelJump = titleLink?.getAttribute("href") || "";
    column.appendChild(titleButton);

    questionLinks.forEach((link) => {
      const questionButton = document.createElement("button");
      questionButton.type = "button";
      questionButton.className = "contents-curtain-question";
      questionButton.textContent = link.textContent?.trim() || "";
      questionButton.dataset.panelJump = link.getAttribute("href") || "";
      column.appendChild(questionButton);
    });

    contentsCurtainGrid.appendChild(column);
  });
}

function buildPanelSearchResults() {
  if (!panelSearchResults) {
    return;
  }

  const visibleNavCards = navCards.filter((card) => !card.classList.contains("is-hidden"));
  panelSearchResults.innerHTML = "";

  visibleNavCards.slice(0, 10).forEach((card) => {
    const titleLink = card.querySelector(":scope > a");
    const firstQuestion = card.querySelector(".toc-subnav a");
    const result = document.createElement("button");

    result.type = "button";
    result.className = "panel-search-result";
    result.dataset.panelJump = titleLink?.getAttribute("href") || "";
    result.innerHTML = `
      <strong>${titleLink?.textContent?.trim() || ""}</strong>
      <span>${firstQuestion?.textContent?.trim() || "Open this chapter in the plan."}</span>
    `;
    panelSearchResults.appendChild(result);
  });
}

function bindSectionControls() {
  document.querySelectorAll("[data-toggle-section]").forEach((button) => {
    button.addEventListener("click", () => {
      const section = button.closest("[data-section]");
      const sectionKey = button.dataset.toggleSection;

      storedCollapsed[sectionKey] = !storedCollapsed[sectionKey];
      saveCollapsed();
      hydrateCollapsedState();

      if (!storedCollapsed[sectionKey]) {
        section?.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    });
  });

  document.querySelectorAll("[data-listen-section]").forEach((button) => {
    button.addEventListener("click", () => {
      const section = button.closest("[data-section]");
      readSectionAloud(section);
    });
    button.addEventListener("mouseenter", () => {
      if (button.dataset.listenSection !== activeSpeechSectionKey) {
        button.innerHTML = iconGlyph("play");
      }
    });
    button.addEventListener("mouseleave", updateSectionListenButtons);
  });

  document.querySelectorAll("[data-notes-section]").forEach((button) => {
    button.addEventListener("click", () => {
      focusSectionNotes(button.dataset.notesSection);
    });
  });
}

function setAllSectionsCollapsed(shouldCollapse) {
  sections.forEach((section) => {
    const sectionKey = getSectionKey(section);
    if (sectionKey) {
      storedCollapsed[sectionKey] = shouldCollapse;
    }
  });
  saveCollapsed();
  hydrateCollapsedState();
  setActiveLink();
}

function applySearch(term) {
  const query = term.trim().toLowerCase();

  sections.forEach((section) => {
    const haystack = `${section.dataset.search || ""} ${section.textContent}`.toLowerCase();
    section.classList.toggle("is-hidden", query !== "" && !haystack.includes(query));
  });

  navCards.forEach((card) => {
    const haystack = (card.dataset.search || "").toLowerCase();
    card.classList.toggle("is-hidden", query !== "" && !haystack.includes(query));
  });
}

function setActiveLink() {
  let activeId = sections[0]?.id;
  const offset = window.innerHeight * 0.24;
  let activeQuestionId = null;

  sections.forEach((section) => {
    if (!section.classList.contains("is-hidden") && section.getBoundingClientRect().top - offset <= 0) {
      activeId = section.id;
    }
  });

  document.querySelectorAll(".question-card[id]").forEach((card) => {
    const parentSection = card.closest("[data-section]");
    if (
      parentSection &&
      !parentSection.classList.contains("is-hidden") &&
      !parentSection.classList.contains("is-collapsed") &&
      card.getBoundingClientRect().top - offset <= 0
    ) {
      activeQuestionId = card.id;
    }
  });

  topLinks.forEach((link) => {
    link.classList.toggle("active", link.getAttribute("href") === `#${activeId}`);
  });

  if (activeChapterLabel) {
    const activeLink = topLinks.find((link) => link.classList.contains("active"));
    activeChapterLabel.textContent = activeLink?.textContent?.trim() || "Executive Summary";
  }

  subLinks.forEach((link) => {
    const href = link.getAttribute("href");
    const isQuestionMatch = activeQuestionId && href === `#${activeQuestionId}`;
    const isSectionMatch = !activeQuestionId && href?.startsWith(`#${activeId}-question-0`);
    link.classList.toggle("active", Boolean(isQuestionMatch || isSectionMatch));
  });
}

function exportCommentsOverview() {
  const lines = Object.entries(storedComments)
    .filter(([, value]) => String(value || "").trim() !== "")
    .map(([section, comment]) => `${section}\n${"=".repeat(section.length)}\n${comment.trim()}`)
    .join("\n\n");

  const content = lines || "No comments have been saved yet.";
  const blob = new Blob([content], { type: "text/plain" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "formicor-comments-overview.txt";
  link.click();
  URL.revokeObjectURL(url);
}

function generateBusinessPlan() {
  const content = document.querySelector("#planContent");

  if (!content) {
    window.print();
    return;
  }

  const clonedContent = content.cloneNode(true);
  clonedContent
    .querySelectorAll(".comment-panel, .toggle-button, .section-controls")
    .forEach((node) => node.remove());

  const printWindow = window.open("", "_blank");

  if (!printWindow) {
    window.print();
    return;
  }

  printWindow.document.write(`
    <!doctype html>
    <html>
      <head>
        <title>FORMICOR Strategic Business Plan</title>
        <style>
          body {
            font-family: -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif;
            padding: 40px;
            color: #0f172a;
            line-height: 1.7;
          }
          h1 { font-size: 34px; margin-bottom: 10px; }
          h2 { font-size: 26px; margin-top: 40px; }
          h3 { font-size: 18px; margin-top: 24px; }
          section { page-break-inside: avoid; margin-bottom: 40px; }
          table { width: 100%; border-collapse: collapse; }
          th, td { border: 1px solid #cbd5e1; padding: 10px; text-align: left; }
          th { background: #164336; color: #fff; }
        </style>
      </head>
      <body>
        <h1>FORMICOR Strategic Business Plan</h1>
        <p><strong>Business:</strong> Real Estate Investment Platform</p>
        ${clonedContent.innerHTML}
      </body>
    </html>
  `);
  printWindow.document.close();

  setTimeout(() => {
    printWindow.focus();
    printWindow.print();
  }, 500);
}

function renderNotesPanel() {
  if (!notesPanel) {
    return;
  }

  const noteEntries = sections
    .map((section) => {
      const title = getSectionTitle(section);
      const commentKey = getCommentKey(section);
      const note = storedComments[commentKey] || "";
      return { title, commentKey, note };
    })
    .filter((entry) => entry.note.trim() !== "");

  notesPanel.innerHTML = `
    <div class="panel-two-up">
      <div class="panel-lead">
        <span>Notes</span>
        <h2>Review chapter notes and reader comments.</h2>
        <p>Open saved notes directly in their chapter and keep review comments attached to the plan itself.</p>
      </div>
      <div class="panel-tools-grid">
        <button type="button" class="panel-tool-card" id="notesExportShortcut">
          <strong>Export note summary</strong>
          <span>Download all saved notes across the current FORMICOR plan.</span>
        </button>
        <button type="button" class="panel-tool-card" data-panel-jump="#section-0">
          <strong>Jump to the first chapter</strong>
          <span>Return to the executive summary and begin a full-document review.</span>
        </button>
      </div>
    </div>
    <div class="notes-runtime-list">
      ${
        noteEntries.length
          ? noteEntries
              .map(
                (entry) => `
                  <button type="button" class="note-runtime-card" data-note-jump="${entry.commentKey}">
                    <strong>${entry.title}</strong>
                    <span>${entry.note.trim().slice(0, 180)}${entry.note.trim().length > 180 ? "..." : ""}</span>
                  </button>
                `,
              )
              .join("")
          : `<div class="panel-search-card"><label>Saved notes</label><p>No chapter notes have been saved yet.</p></div>`
      }
    </div>
  `;

  notesPanel.querySelector("#notesExportShortcut")?.addEventListener("click", () => {
    exportCommentsOverview();
    showTopbarPanel(null);
  });

  notesPanel.querySelectorAll("[data-note-jump]").forEach((button) => {
    button.addEventListener("click", () => {
      focusSectionNotes(button.dataset.noteJump);
      showTopbarPanel(null);
    });
  });

  bindPanelJumpTargets();
}

function renderProfilePanel() {
  if (!profilePanel) {
    return;
  }

  const nda = getActiveUserNda();
  const viewerList = users
    .map((user) => {
      const canDelete = currentUser?.role === "admin" && user.username !== currentUser.username;
      return `
        <div class="viewer-row">
          <div>
            <strong>${user.displayName}</strong>
            <span>${user.username} · ${user.role}</span>
          </div>
          ${canDelete ? `<button type="button" class="viewer-delete" data-delete-user="${user.username}">Delete</button>` : ""}
        </div>
      `;
    })
    .join("");

  profilePanel.innerHTML = `
    <div class="panel-two-up">
      <div class="panel-lead">
        <span>Profile</span>
        <h2>${currentUser?.displayName || "FORMICOR Viewer"}</h2>
        <p>Current access is stored locally in this browser. NDA acknowledgement and viewer accounts stay attached to this machine.</p>
        <div class="profile-card-copy">
          <strong>${currentUser?.username || "viewer"}</strong>
          <p>Role: ${currentUser?.role || "viewer"}</p>
          <p>NDA: ${nda ? `Accepted on ${new Date(nda.acceptedAt).toLocaleDateString()}` : "Pending"}</p>
        </div>
      </div>
      <div class="panel-search-card">
        <label>Session</label>
        <div class="profile-management">
          <button type="button" class="panel-tool-card" id="logoutPortalUser">
            <strong>Log out</strong>
            <span>Return to the portal login page and require passcode entry again.</span>
          </button>
          ${
            currentUser?.role === "admin"
              ? `
                <div class="viewer-admin">
                  <label for="viewerDisplayName">Create viewer</label>
                  <input id="viewerDisplayName" type="text" placeholder="Viewer name" />
                  <input id="viewerUsername" type="text" placeholder="Username" />
                  <input id="viewerPin" type="text" inputmode="numeric" maxlength="4" placeholder="4-digit passcode" />
                  <select id="viewerRole">
                    <option value="viewer">Viewer</option>
                    <option value="admin">Admin</option>
                  </select>
                  <button type="button" id="createViewerButton">Create viewer</button>
                </div>
                <div class="viewer-list">
                  <label>Existing viewers</label>
                  ${viewerList}
                </div>
              `
              : ""
          }
        </div>
      </div>
    </div>
  `;

  profilePanel.querySelector("#logoutPortalUser")?.addEventListener("click", logoutPortalUser);

  profilePanel.querySelector("#createViewerButton")?.addEventListener("click", () => {
    const displayName = profilePanel.querySelector("#viewerDisplayName")?.value.trim() || "";
    const username = profilePanel.querySelector("#viewerUsername")?.value.trim().toLowerCase() || "";
    const pin = profilePanel.querySelector("#viewerPin")?.value.trim() || "";
    const role = profilePanel.querySelector("#viewerRole")?.value || "viewer";

    if (!displayName || !username || !/^\d{4}$/.test(pin)) {
      window.alert("Create a viewer with a name, a username, and a 4-digit passcode.");
      return;
    }

    if (users.some((user) => user.username === username)) {
      window.alert("That username already exists.");
      return;
    }

    users.push({ displayName, username, pin, role });
    saveUsers();
    renderProfilePanel();
    updateAuthUserOptions();
  });

  profilePanel.querySelectorAll("[data-delete-user]").forEach((button) => {
    button.addEventListener("click", () => {
      const username = button.dataset.deleteUser;
      users = users.filter((user) => user.username !== username);
      delete storedNda[username];
      saveUsers();
      saveNda();
      renderProfilePanel();
      updateAuthUserOptions();
    });
  });
}

function updateViewerMode() {
  document.body.classList.toggle("viewer-mode", !isAdmin());
  document.body.classList.toggle("admin-mode", isAdmin());
}

function bindPanelJumpTargets() {
  document.querySelectorAll("[data-panel-jump]").forEach((button) => {
    if (button.dataset.jumpBound === "true") {
      return;
    }
    button.dataset.jumpBound = "true";
    button.addEventListener("click", () => {
      const target = document.querySelector(button.dataset.panelJump);
      showTopbarPanel(null);
      target?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  });
}

function buildAuthUi() {
  if (authUi) {
    return authUi;
  }

  const shell = document.createElement("div");
  shell.className = "auth-shell";
  shell.id = "authShell";
  shell.innerHTML = `
    <section class="auth-screen auth-screen-login" id="loginScreen">
      <div class="auth-shell-inner">
        <h1 class="auth-title">Enter Passcode</h1>
        <div class="auth-card">
          <label class="auth-label" for="loginUserSelect">Portal User</label>
          <select id="loginUserSelect" class="auth-select"></select>
          <div class="passcode-dots" aria-hidden="true">
            <div class="passcode-dot" data-passcode-slot="0"></div>
            <div class="passcode-dot" data-passcode-slot="1"></div>
            <div class="passcode-dot" data-passcode-slot="2"></div>
            <div class="passcode-dot" data-passcode-slot="3"></div>
          </div>
          <div class="passcode-pad" aria-label="Passcode keypad">
            <button type="button" class="keypad-button" data-digit="1"><span class="keypad-number">1</span><span class="keypad-letters">&nbsp;</span></button>
            <button type="button" class="keypad-button" data-digit="2"><span class="keypad-number">2</span><span class="keypad-letters">ABC</span></button>
            <button type="button" class="keypad-button" data-digit="3"><span class="keypad-number">3</span><span class="keypad-letters">DEF</span></button>
            <button type="button" class="keypad-button" data-digit="4"><span class="keypad-number">4</span><span class="keypad-letters">GHI</span></button>
            <button type="button" class="keypad-button" data-digit="5"><span class="keypad-number">5</span><span class="keypad-letters">JKL</span></button>
            <button type="button" class="keypad-button" data-digit="6"><span class="keypad-number">6</span><span class="keypad-letters">MNO</span></button>
            <button type="button" class="keypad-button" data-digit="7"><span class="keypad-number">7</span><span class="keypad-letters">PQRS</span></button>
            <button type="button" class="keypad-button" data-digit="8"><span class="keypad-number">8</span><span class="keypad-letters">TUV</span></button>
            <button type="button" class="keypad-button" data-digit="9"><span class="keypad-number">9</span><span class="keypad-letters">WXYZ</span></button>
            <button type="button" class="keypad-aux-button" id="passcodeHelp">Need Help</button>
            <button type="button" class="keypad-button" data-digit="0"><span class="keypad-number">0</span><span class="keypad-letters">&nbsp;</span></button>
            <button type="button" class="keypad-aux-button" id="passcodeDelete">Delete</button>
          </div>
          <div class="auth-error" id="loginError" hidden></div>
        </div>
      </div>
    </section>
    <section class="auth-screen auth-screen-nda" id="ndaScreen" hidden>
      <div class="nda-shell">
        <div class="nda-card">
          <div class="nda-kicker">Confidentiality Acknowledgement</div>
          <h2>Before entering the portal, accept the NDA.</h2>
          <p class="nda-copy">The material in this FORMICOR portal is confidential and intended only for authorized readers. By continuing, you acknowledge that the plan, financial logic, growth approach, and internal notes must not be shared outside the approved review process.</p>
          <div class="nda-grid">
            <label>
              <span>Full name</span>
              <input id="ndaFullName" type="text" />
            </label>
            <label>
              <span>Email</span>
              <input id="ndaEmail" type="email" />
            </label>
            <label class="nda-address">
              <span>Address</span>
              <textarea id="ndaAddress"></textarea>
            </label>
          </div>
          <label class="nda-checkbox">
            <input id="ndaAcknowledge" type="checkbox" />
            <span>I have read and accept the confidentiality terms for this portal.</span>
          </label>
          <div class="auth-actions">
            <button type="button" class="nda-secondary" id="ndaBackButton">Back</button>
            <button type="button" class="nda-primary" id="ndaAcceptButton">Accept and Enter</button>
          </div>
          <div class="auth-error" id="ndaError" hidden></div>
        </div>
      </div>
    </section>
  `;

  document.body.appendChild(shell);
  authUi = {
    shell,
    loginScreen: shell.querySelector("#loginScreen"),
    ndaScreen: shell.querySelector("#ndaScreen"),
    userSelect: shell.querySelector("#loginUserSelect"),
    loginError: shell.querySelector("#loginError"),
    ndaError: shell.querySelector("#ndaError"),
    dots: Array.from(shell.querySelectorAll("[data-passcode-slot]")),
    pin: "",
  };

  shell.querySelectorAll("[data-digit]").forEach((button) => {
    button.addEventListener("click", () => {
      if (authUi.pin.length >= 4) {
        return;
      }
      authUi.pin += button.dataset.digit;
      syncAuthPasscodeDots();
      if (authUi.pin.length === 4) {
        attemptLogin();
      }
    });
  });

  shell.querySelector("#passcodeDelete")?.addEventListener("click", () => {
    authUi.pin = authUi.pin.slice(0, -1);
    syncAuthPasscodeDots();
  });

  shell.querySelector("#passcodeHelp")?.addEventListener("click", () => {
    window.alert("Use the assigned viewer account and 4-digit passcode to enter the portal.");
  });

  shell.querySelector("#ndaAcceptButton")?.addEventListener("click", acceptNdaAndEnter);
  shell.querySelector("#ndaBackButton")?.addEventListener("click", () => {
    currentSession = null;
    currentUser = null;
    saveSession();
    showLoginScreen();
  });

  window.addEventListener("keydown", (event) => {
    if (authUi.shell.hidden) {
      return;
    }
    if (/^[0-9]$/.test(event.key) && !authUi.ndaScreen.hidden) {
      return;
    }
    if (/^[0-9]$/.test(event.key)) {
      event.preventDefault();
      if (authUi.pin.length < 4) {
        authUi.pin += event.key;
        syncAuthPasscodeDots();
        if (authUi.pin.length === 4) {
          attemptLogin();
        }
      }
      return;
    }
    if (event.key === "Backspace" && !authUi.loginScreen.hidden) {
      event.preventDefault();
      authUi.pin = authUi.pin.slice(0, -1);
      syncAuthPasscodeDots();
    }
  });

  updateAuthUserOptions();
  syncAuthPasscodeDots();
  return authUi;
}

function updateAuthUserOptions() {
  const ui = buildAuthUi();
  ui.userSelect.innerHTML = users
    .map((user) => `<option value="${user.username}">${user.displayName} · ${user.username}</option>`)
    .join("");
}

function syncAuthPasscodeDots() {
  const ui = buildAuthUi();
  ui.dots.forEach((dot, index) => {
    dot.classList.toggle("filled", index < ui.pin.length);
  });
}

function showLoginScreen() {
  const ui = buildAuthUi();
  ui.shell.hidden = false;
  ui.loginScreen.hidden = false;
  ui.ndaScreen.hidden = true;
  ui.pin = "";
  syncAuthPasscodeDots();
  ui.loginError.hidden = true;
  ui.loginError.textContent = "";
  document.body.classList.remove("is-portal-unlocked");
}

function showNdaScreen() {
  const ui = buildAuthUi();
  ui.shell.hidden = false;
  ui.loginScreen.hidden = true;
  ui.ndaScreen.hidden = false;
  ui.ndaError.hidden = true;
  ui.ndaError.textContent = "";

  const saved = getActiveUserNda();
  ui.ndaScreen.querySelector("#ndaFullName").value = saved?.fullName || currentUser?.displayName || "";
  ui.ndaScreen.querySelector("#ndaEmail").value = saved?.email || "";
  ui.ndaScreen.querySelector("#ndaAddress").value = saved?.address || "";
  ui.ndaScreen.querySelector("#ndaAcknowledge").checked = false;
}

function unlockPortal() {
  const ui = buildAuthUi();
  ui.shell.hidden = true;
  document.body.classList.add("is-portal-unlocked");
  updateViewerMode();
  refreshEditableFields();
  updateProfileButton();
  renderProfilePanel();
  renderNotesPanel();
  hydrateBookmarks();
  syncTopbarSurface();
}

function attemptLogin() {
  const ui = buildAuthUi();
  const username = ui.userSelect.value;
  const user = users.find((entry) => entry.username === username);

  if (!user || user.pin !== ui.pin) {
    ui.loginError.hidden = false;
    ui.loginError.textContent = "Incorrect passcode. Please try again.";
    ui.pin = "";
    syncAuthPasscodeDots();
    return;
  }

  currentUser = user;
  currentSession = {
    username: user.username,
    role: user.role,
    loggedInAt: new Date().toISOString(),
  };
  saveSession();

  if (storedNda[user.username]) {
    unlockPortal();
  } else {
    showNdaScreen();
  }
}

function acceptNdaAndEnter() {
  const ui = buildAuthUi();
  const fullName = ui.ndaScreen.querySelector("#ndaFullName").value.trim();
  const email = ui.ndaScreen.querySelector("#ndaEmail").value.trim();
  const address = ui.ndaScreen.querySelector("#ndaAddress").value.trim();
  const checked = ui.ndaScreen.querySelector("#ndaAcknowledge").checked;

  if (!fullName || !email || !address || !checked) {
    ui.ndaError.hidden = false;
    ui.ndaError.textContent = "Complete the acknowledgement fields and accept the NDA to continue.";
    return;
  }

  storedNda[currentUser.username] = {
    fullName,
    email,
    address,
    acceptedAt: new Date().toISOString(),
  };
  saveNda();
  unlockPortal();
}

function logoutPortalUser() {
  cancelReadAloud();
  currentSession = null;
  currentUser = null;
  saveSession();
  showTopbarPanel(null);
  updateViewerMode();
  showLoginScreen();
}

function updateProfileButton() {
  const button = document.querySelector("#toggleProfilePanel");
  if (!button) {
    return;
  }
  button.textContent = currentUser ? getFirstName(currentUser.displayName) : "Profile";
}

function initializePortal() {
  removeLegacyCompleteButtons();
  buildCommentPanels();
  buildEditableFields();
  buildQuestionControls();
  buildContentsCurtain();
  buildPanelSearchResults();
  buildChapterSurfaceDetails();
  buildSectionControls();
  hydrateCollapsedState();
  bindSectionControls();
  renderNotesPanel();
  renderProfilePanel();
  updateViewerMode();
  hydrateBookmarks();
  setActiveLink();
  updateProfileButton();
  bindPanelJumpTargets();

  topbarButtons.contents?.addEventListener("click", () => showTopbarPanel("contents"));
  topbarButtons.notes?.addEventListener("click", () => {
    renderNotesPanel();
    showTopbarPanel("notes");
  });
  topbarButtons.search?.addEventListener("click", () => showTopbarPanel("search"));
  topbarButtons.help?.addEventListener("click", () => showTopbarPanel("help"));
  topbarButtons.profile?.addEventListener("click", () => {
    renderProfilePanel();
    showTopbarPanel("profile");
  });
  topbarButtons.tools?.addEventListener("click", () => showTopbarPanel("tools"));

  fullscreenButton?.addEventListener("click", () => {
    toggleFullscreenMode();
    showTopbarPanel(null);
  });
  updateFullscreenButtonState();
  document.querySelector("#snapshotPrev")?.addEventListener("click", () => scrollSnapshot("left"));
  document.querySelector("#snapshotNext")?.addEventListener("click", () => scrollSnapshot("right"));
  document.querySelector("#toggleInterstitialVideo")?.addEventListener("click", toggleInterstitialVideo);
  document.querySelector("#goTopButton")?.addEventListener("click", () => window.scrollTo({ top: 0, behavior: "smooth" }));

  document.querySelector("#expandAllSections")?.addEventListener("click", () => {
    setAllSectionsCollapsed(false);
    showTopbarPanel(null);
  });

  document.querySelector("#collapseAllSections")?.addEventListener("click", () => {
    setAllSectionsCollapsed(true);
    showTopbarPanel(null);
  });

  document.querySelector("#topbarExportComments")?.addEventListener("click", () => {
    exportCommentsOverview();
    showTopbarPanel(null);
  });

  document.querySelector("#topbarGeneratePlan")?.addEventListener("click", () => {
    generateBusinessPlan();
    showTopbarPanel(null);
  });

  document.querySelector("#openHelpFromTools")?.addEventListener("click", () => {
    showTopbarPanel("help");
  });

  document.querySelector("#panelSearch")?.addEventListener("input", (event) => {
    const searchInput = document.querySelector("#search");
    if (searchInput) {
      searchInput.value = event.target.value;
    }
    applySearch(event.target.value);
    buildPanelSearchResults();
    bindPanelJumpTargets();
    setActiveLink();
  });

  document.querySelector("#clearPanelSearch")?.addEventListener("click", () => {
    const panelSearch = document.querySelector("#panelSearch");
    const searchInput = document.querySelector("#search");
    if (panelSearch) {
      panelSearch.value = "";
    }
    if (searchInput) {
      searchInput.value = "";
    }
    applySearch("");
    buildPanelSearchResults();
    bindPanelJumpTargets();
    setActiveLink();
  });

  document.querySelector("#search")?.addEventListener("input", (event) => {
    const panelSearch = document.querySelector("#panelSearch");
    if (panelSearch && panelSearch.value !== event.target.value) {
      panelSearch.value = event.target.value;
    }
    applySearch(event.target.value);
    buildPanelSearchResults();
    bindPanelJumpTargets();
    setActiveLink();
  });

  document.querySelector("#exportComments")?.addEventListener("click", exportCommentsOverview);
  document.querySelector("#generatePlan")?.addEventListener("click", generateBusinessPlan);

  window.addEventListener("scroll", setActiveLink, { passive: true });
  window.addEventListener("scroll", syncTopbarSurface, { passive: true });
  window.addEventListener("scroll", () => {
    document.querySelector("#goTopButton")?.classList.toggle("is-visible", window.scrollY > 700);
  }, { passive: true });
  window.addEventListener("resize", setActiveLink);
  window.addEventListener("resize", syncTopbarSurface);
  window.addEventListener("resize", syncSnapshotAlignment);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      showTopbarPanel(null);
      cancelReadAloud();
    }
  });

  syncTopbarSurface();
  syncSnapshotAlignment();
}

async function main() {
  await hydratePersistentState();
  buildAuthUi();
  updateAuthUserOptions();
  initializePortal();

  if (currentUser && getActiveUserNda()) {
    unlockPortal();
  } else if (currentUser) {
    showNdaScreen();
  } else {
    showLoginScreen();
  }
}

main();
