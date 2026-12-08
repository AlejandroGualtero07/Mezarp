import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import {
  getAuth,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  updateProfile
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import {
  getFirestore,
  collection,
  addDoc,
  setDoc,
  updateDoc,
  doc,
  query,
  where,
  orderBy,
  onSnapshot,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./service-worker.js").catch(() => {});
  });
}

const firebaseConfig = {
  apiKey: "AIzaSyDlf13Sw1HMaTKk7fusOm89YVpxEhbhFAk",
  authDomain: "mezarp-70175.firebaseapp.com",
  projectId: "mezarp-70175",
  storageBucket: "mezarp-70175.firebasestorage.app",
  messagingSenderId: "690323332990",
  appId: "1:690323332990:web:7f9c2533e680fe9d57dd2f",
  measurementId: "G-0VB0XVSZL1"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

let currentUser = null;
let currentChatId = null;
let currentOtherUserEmail = null;
let cachedChats = [];
let cachedUsers = [];
let isLiteMode = true;
let activeTab = "active"; // "active" | "archived"
let editingMessageId = null;

let mediaRecorder = null;
let audioChunks = [];
let isRecordingAudio = false;

let unsubscribeMessages = null;
let unsubscribeChats = null;
let unsubscribeUsers = null;
let unsubscribeTyping = null;
let typingTimeout = null;

const QUEUE_KEY = "mezarp_offline_queue_v1";
const READ_KEY = "mezarp_last_read_v1";
const ARCHIVED_KEY = "mezarp_archived_chats_v1";
const ALIAS_KEY = "mezarp_contact_aliases_v1";

// DOM
const authScreen = document.getElementById("auth-screen");
const chatScreen = document.getElementById("chat-screen");
const authForm = document.getElementById("auth-form");
const authNickname = document.getElementById("auth-nickname");
const authEmail = document.getElementById("auth-email");
const authPassword = document.getElementById("auth-password");
const btnRegister = document.getElementById("btn-register");
const authError = document.getElementById("auth-error");

const btnToggleLite = document.getElementById("btn-toggle-lite");
const btnEditNick = document.getElementById("btn-edit-nick");
const nicknameForm = document.getElementById("nickname-form");
const newNicknameInput = document.getElementById("new-nickname-input");
const btnCancelNick = document.getElementById("btn-cancel-nick");
const btnLogout = document.getElementById("btn-logout");

const searchChatsInput = document.getElementById("search-chats");
const targetEmail = document.getElementById("target-email");
const btnStartChat = document.getElementById("btn-start-chat");
const usersSuggestions = document.getElementById("users-suggestions");
const chatError = document.getElementById("chat-error");
const tabActiveChats = document.getElementById("tab-active-chats");
const tabArchivedChats = document.getElementById("tab-archived-chats");
const chatsList = document.getElementById("chats-list");

const btnBackChats = document.getElementById("btn-back-chats");
const activeUserBox = document.getElementById("active-user-box");
const activeChatTitle = document.getElementById("active-chat-title");
const activeChatStatus = document.getElementById("active-chat-status");
const targetAvatar = document.getElementById("target-avatar");
const btnContactNick = document.getElementById("btn-contact-nick");
const btnArchiveChat = document.getElementById("btn-archive-chat");
const contactAliasForm = document.getElementById("contact-alias-form");
const contactAliasInput = document.getElementById("contact-alias-input");
const btnCancelAlias = document.getElementById("btn-cancel-alias");
const noChatSelectedTitle = document.getElementById("no-chat-selected-title");

const messagesContainer = document.getElementById("messages-container");
const editMessageBar = document.getElementById("edit-message-bar");
const editMessagePreview = document.getElementById("edit-message-preview");
const btnCancelEdit = document.getElementById("btn-cancel-edit");
const messageForm = document.getElementById("message-form");
const btnAudioRecord = document.getElementById("btn-audio-record");
const messageInput = document.getElementById("message-input");

function clearListeners() {
  if (unsubscribeMessages) unsubscribeMessages();
  if (unsubscribeChats) unsubscribeChats();
  if (unsubscribeUsers) unsubscribeUsers();
  if (unsubscribeTyping) unsubscribeTyping();
  unsubscribeMessages = null;
  unsubscribeChats = null;
  unsubscribeUsers = null;
  unsubscribeTyping = null;
}

function humanAuthError(code) {
  switch (code) {
    case "auth/email-already-in-use":
      return "Ese correo ya está registrado.";
    case "auth/invalid-email":
      return "Formato de correo no válido.";
    case "auth/weak-password":
      return "La contraseña debe tener al menos 6 caracteres.";
    case "auth/invalid-credential":
    case "auth/user-not-found":
    case "auth/wrong-password":
      return "Correo o contraseña incorrectos.";
    default:
      return "No se pudo completar la acción.";
  }
}

function applyDisplayName(name) {
  const clean = (name || "").trim();
  if (!clean) return;
  document.getElementById("current-user-name").textContent = clean;
  document.getElementById("my-avatar").textContent = clean.charAt(0).toUpperCase();
}

// ALMACENAMIENTO LOCAL
function readJsonStorage(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key) || JSON.stringify(fallback));
  } catch {
    return fallback;
  }
}

function writeJsonStorage(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

function getQueue() {
  return readJsonStorage(QUEUE_KEY, []);
}

function saveQueue(q) {
  writeJsonStorage(QUEUE_KEY, q);
}

function getLastReadMap() {
  return readJsonStorage(READ_KEY, {});
}

function markChatAsRead(chatId) {
  if (!chatId) return;
  const map = getLastReadMap();
  map[chatId] = Date.now();
  writeJsonStorage(READ_KEY, map);
}

function getArchivedIds() {
  return readJsonStorage(ARCHIVED_KEY, []);
}

function isChatArchived(chatId) {
  return getArchivedIds().includes(chatId);
}

function toggleArchiveChat(chatId) {
  if (!chatId) return;
  const list = getArchivedIds();
  const idx = list.indexOf(chatId);
  if (idx >= 0) {
    list.splice(idx, 1);
  } else {
    list.push(chatId);
  }
  writeJsonStorage(ARCHIVED_KEY, list);
  updateArchiveButtonLabel();
  renderChatsList();
}

function updateArchiveButtonLabel() {
  if (!currentChatId) return;
  btnArchiveChat.textContent = isChatArchived(currentChatId) ? "Desarchivar" : "Archivar";
}

function getContactAliases() {
  return readJsonStorage(ALIAS_KEY, {});
}

function setContactAlias(email, alias) {
  const map = getContactAliases();
  const clean = (alias || "").trim();
  if (clean) {
    map[email.toLowerCase()] = clean;
  } else {
    delete map[email.toLowerCase()];
  }
  writeJsonStorage(ALIAS_KEY, map);
}

function getContactLabel(email) {
  const lower = (email || "").toLowerCase();
  const aliases = getContactAliases();
  if (aliases[lower]) return aliases[lower];
  const found = cachedUsers.find((u) => u.email === lower);
  return found?.displayName || lower;
}

// MODO LITE / FULL
function syncAudioAvailability() {
  if (isLiteMode) {
    btnAudioRecord.classList.add("hidden");
    if (isRecordingAudio && mediaRecorder) {
      mediaRecorder.stop();
    }
  } else {
    btnAudioRecord.classList.remove("hidden");
  }
}

btnToggleLite.addEventListener("click", async () => {
  isLiteMode = !isLiteMode;
  btnToggleLite.textContent = isLiteMode ? "Lite" : "Full";
  btnToggleLite.classList.toggle("lite-on", isLiteMode);
  syncAudioAvailability();

  if (currentChatId) {
    updateStatusText();
    if (isLiteMode) {
      clearTimeout(typingTimeout);
      await setTypingStatus(false);
      if (unsubscribeTyping) {
        unsubscribeTyping();
        unsubscribeTyping = null;
      }
    } else {
      listenToTyping(currentChatId);
    }
  }
});

function updateStatusText() {
  if (!navigator.onLine) {
    activeChatStatus.textContent = "Sin red · se enviará al reconectar";
    activeChatStatus.className = "status-text lite";
    return;
  }
  if (isLiteMode) {
    activeChatStatus.textContent = "Lite activo · ahorro máximo";
    activeChatStatus.className = "status-text lite";
  } else {
    activeChatStatus.textContent = "Modo Full · audio y estado en vivo";
    activeChatStatus.className = "status-text";
  }
}

async function flushOfflineQueue() {
  if (!navigator.onLine || !currentUser) return;
  const queue = getQueue();
  if (queue.length === 0) return;

  const remaining = [];
  for (const item of queue) {
    try {
      await addDoc(collection(db, "chats", item.chatId, "messages"), {
        sender: item.sender,
        text: item.text,
        type: "text",
        deleted: false,
        edited: false,
        timestamp: serverTimestamp()
      });
      await setDoc(doc(db, "chats", item.chatId), {
        lastMessage: item.text,
        lastSender: item.sender,
        updatedAt: serverTimestamp()
      }, { merge: true });
    } catch {
      remaining.push(item);
    }
  }
  saveQueue(remaining);
  if (currentChatId) listenToMessages(currentChatId);
}

window.addEventListener("online", () => {
  flushOfflineQueue();
  if (currentChatId) updateStatusText();
});

window.addEventListener("offline", () => {
  if (currentChatId) updateStatusText();
});

onAuthStateChanged(auth, async (user) => {
  if (user) {
    currentUser = user;
    const emailLower = user.email.toLowerCase();
    const fallbackName = emailLower.split("@")[0];
    const displayName = user.displayName || authNickname.value.trim() || fallbackName;

    document.getElementById("current-user-email").textContent = emailLower;
    applyDisplayName(displayName);
    syncAudioAvailability();

    await setDoc(doc(db, "users", user.uid), {
      uid: user.uid,
      email: emailLower,
      displayName,
      lastSeen: serverTimestamp()
    }, { merge: true });

    authScreen.classList.add("hidden");
    chatScreen.classList.remove("hidden");
    chatScreen.classList.remove("chat-open");
    nicknameForm.classList.add("hidden");
    contactAliasForm.classList.add("hidden");
    cancelEditingMessage();

    listenToUsersDirectory();
    listenToChatsList();
    flushOfflineQueue();
  } else {
    currentUser = null;
    currentChatId = null;
    currentOtherUserEmail = null;
    cachedChats = [];
    cachedUsers = [];
    cancelEditingMessage();
    clearListeners();
    authScreen.classList.remove("hidden");
    chatScreen.classList.add("hidden");
    chatScreen.classList.remove("chat-open");
  }
});

authForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  authError.textContent = "";
  try {
    await signInWithEmailAndPassword(auth, authEmail.value.trim(), authPassword.value);
  } catch (err) {
    authError.textContent = humanAuthError(err.code);
  }
});

btnRegister.addEventListener("click", async () => {
  authError.textContent = "";
  const email = authEmail.value.trim();
  const password = authPassword.value;
  const nickname = authNickname.value.trim() || email.split("@")[0];

  if (!email || password.length < 6) {
    authError.textContent = "Ingresa un correo y clave de mín. 6 caracteres.";
    return;
  }

  try {
    const cred = await createUserWithEmailAndPassword(auth, email, password);
    await updateProfile(cred.user, { displayName: nickname });
    applyDisplayName(nickname);
  } catch (err) {
    authError.textContent = humanAuthError(err.code);
  }
});

btnEditNick.addEventListener("click", () => {
  nicknameForm.classList.toggle("hidden");
  if (!nicknameForm.classList.contains("hidden")) {
    newNicknameInput.value = document.getElementById("current-user-name").textContent;
    newNicknameInput.focus();
  }
});

btnCancelNick.addEventListener("click", () => {
  nicknameForm.classList.add("hidden");
  newNicknameInput.value = "";
});

nicknameForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!currentUser) return;
  const updatedNick = newNicknameInput.value.trim();
  if (!updatedNick) return;

  try {
    await updateProfile(currentUser, { displayName: updatedNick });
    await setDoc(doc(db, "users", currentUser.uid), {
      displayName: updatedNick,
      lastSeen: serverTimestamp()
    }, { merge: true });

    applyDisplayName(updatedNick);
    nicknameForm.classList.add("hidden");
    newNicknameInput.value = "";
  } catch (err) {
    console.error("Error al actualizar apodo:", err);
  }
});

btnLogout.addEventListener("click", async () => {
  clearTimeout(typingTimeout);
  await setTypingStatus(false);
  await signOut(auth);
});

btnBackChats.addEventListener("click", async () => {
  clearTimeout(typingTimeout);
  await setTypingStatus(false);
  contactAliasForm.classList.add("hidden");
  cancelEditingMessage();
  chatScreen.classList.remove("chat-open");
});

// APODO DEL CONTACTO Y ARCHIVAR
btnContactNick.addEventListener("click", () => {
  if (!currentOtherUserEmail) return;
  contactAliasForm.classList.toggle("hidden");
  if (!contactAliasForm.classList.contains("hidden")) {
    const aliases = getContactAliases();
    contactAliasInput.value = aliases[currentOtherUserEmail] || "";
    contactAliasInput.focus();
  }
});

btnCancelAlias.addEventListener("click", () => {
  contactAliasForm.classList.add("hidden");
});

contactAliasForm.addEventListener("submit", (e) => {
  e.preventDefault();
  if (!currentOtherUserEmail) return;
  setContactAlias(currentOtherUserEmail, contactAliasInput.value);
  const label = getContactLabel(currentOtherUserEmail);
  activeChatTitle.textContent = label;
  targetAvatar.textContent = label.charAt(0).toUpperCase();
  contactAliasForm.classList.add("hidden");
  renderChatsList();
});

btnArchiveChat.addEventListener("click", () => {
  if (!currentChatId) return;
  toggleArchiveChat(currentChatId);
});

tabActiveChats.addEventListener("click", () => {
  activeTab = "active";
  tabActiveChats.classList.add("active");
  tabArchivedChats.classList.remove("active");
  renderChatsList();
});

tabArchivedChats.addEventListener("click", () => {
  activeTab = "archived";
  tabArchivedChats.classList.add("active");
  tabActiveChats.classList.remove("active");
  renderChatsList();
});

function getChatId(email1, email2) {
  return [email1.toLowerCase(), email2.toLowerCase()].sort().join("_");
}

function formatTime(timestamp) {
  if (!timestamp) return "";
  const date = timestamp.toDate ? timestamp.toDate() : new Date(timestamp);
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function formatDayLabel(timestamp) {
  if (!timestamp) return "Hoy";
  const date = timestamp.toDate ? timestamp.toDate() : new Date(timestamp);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfMsgDay = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const diffDays = Math.round((startOfToday - startOfMsgDay) / 86400000);

  if (diffDays === 0) return "Hoy";
  if (diffDays === 1) return "Ayer";
  return date.toLocaleDateString([], { day: "numeric", month: "short" });
}

function escapeHTML(str) {
  return str.replace(/[&<>'"]/g, (tag) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "'": "&#39;",
    '"': "&quot;"
  }[tag] || tag));
}

function listenToUsersDirectory() {
  if (unsubscribeUsers) unsubscribeUsers();
  const myEmail = currentUser.email.toLowerCase();

  unsubscribeUsers = onSnapshot(collection(db, "users"), (snapshot) => {
    const list = [];
    snapshot.forEach((docSnap) => {
      const data = docSnap.data();
      if (data.email && data.email !== myEmail) {
        list.push(data);
      }
    });
    cachedUsers = list;
    renderUserSuggestions();
    renderChatsList();
    if (currentOtherUserEmail) {
      const label = getContactLabel(currentOtherUserEmail);
      activeChatTitle.textContent = label;
      targetAvatar.textContent = label.charAt(0).toUpperCase();
    }
  });
}

function renderUserSuggestions() {
  const queryText = targetEmail.value.trim().toLowerCase();
  if (!queryText) {
    usersSuggestions.classList.add("hidden");
    usersSuggestions.innerHTML = "";
    return;
  }

  const matches = cachedUsers.filter((u) =>
    (u.email || "").includes(queryText) || (u.displayName || "").toLowerCase().includes(queryText)
  ).slice(0, 5);

  if (matches.length === 0) {
    usersSuggestions.classList.add("hidden");
    return;
  }

  usersSuggestions.innerHTML = "";
  matches.forEach((u) => {
    const row = document.createElement("div");
    row.className = "suggestion-item";
    row.innerHTML = `
      <strong>${escapeHTML(getContactLabel(u.email))}</strong>
      <span>${escapeHTML(u.email)}</span>
    `;
    row.addEventListener("click", () => {
      targetEmail.value = "";
      usersSuggestions.classList.add("hidden");
      openChat(u.email);
    });
    usersSuggestions.appendChild(row);
  });
  usersSuggestions.classList.remove("hidden");
}

targetEmail.addEventListener("input", renderUserSuggestions);

function renderChatsList() {
  if (!currentUser) return;
  const myEmail = currentUser.email.toLowerCase();
  const filterText = searchChatsInput.value.trim().toLowerCase();
  const readMap = getLastReadMap();
  const archivedIds = getArchivedIds();

  const filtered = cachedChats.filter((chat) => {
    const archived = archivedIds.includes(chat.id);
    if (activeTab === "archived" && !archived) return false;
    if (activeTab === "active" && archived) return false;

    const otherEmail = (chat.participants || []).find((e) => e !== myEmail) || myEmail;
    const label = getContactLabel(otherEmail).toLowerCase();
    const lastMsg = (chat.lastMessage || "").toLowerCase();
    return !filterText || otherEmail.includes(filterText) || label.includes(filterText) || lastMsg.includes(filterText);
  });

  chatsList.innerHTML = "";

  if (filtered.length === 0) {
    chatsList.innerHTML = activeTab === "archived"
      ? '<p class="empty-hint">No tienes chats archivados.</p>'
      : '<p class="empty-hint">No hay conversaciones que coincidan.</p>';
    return;
  }

  filtered.forEach((data) => {
    const otherEmail = (data.participants || []).find((e) => e !== myEmail) || myEmail;
    const displayTitle = getContactLabel(otherEmail);
    const updatedMs = data.updatedAt?.toMillis ? data.updatedAt.toMillis() : 0;
    const lastReadMs = readMap[data.id] || 0;
    const hasUnread = data.id !== currentChatId && data.lastSender && data.lastSender !== myEmail && updatedMs > lastReadMs;

    const item = document.createElement("div");
    item.className = `chat-item ${data.id === currentChatId ? "active" : ""}`;
    item.innerHTML = `
      <div class="avatar secondary">${displayTitle.charAt(0).toUpperCase()}</div>
      <div class="chat-item-info">
        <div class="chat-item-top">
          <span class="chat-item-email">${escapeHTML(displayTitle)}</span>
          ${hasUnread ? '<span class="unread-badge">Nuevo</span>' : ""}
        </div>
        <span class="chat-item-lastmsg">${escapeHTML(data.lastMessage || "Sin mensajes aún")}</span>
      </div>
    `;

    item.addEventListener("click", () => {
      openChat(otherEmail);
    });

    chatsList.appendChild(item);
  });
}

searchChatsInput.addEventListener("input", renderChatsList);

function listenToChatsList() {
  if (unsubscribeChats) unsubscribeChats();

  const myEmail = currentUser.email.toLowerCase();
  const q = query(collection(db, "chats"), where("participants", "array-contains", myEmail));

  unsubscribeChats = onSnapshot(q, (snapshot) => {
    const docs = [];
    snapshot.forEach((docSnap) => {
      docs.push({ id: docSnap.id, ...docSnap.data() });
    });

    docs.sort((a, b) => {
      const timeA = a.updatedAt?.toMillis ? a.updatedAt.toMillis() : 0;
      const timeB = b.updatedAt?.toMillis ? b.updatedAt.toMillis() : 0;
      return timeB - timeA;
    });

    cachedChats = docs;
    renderChatsList();
  });
}

btnStartChat.addEventListener("click", () => {
  chatError.textContent = "";
  const myEmail = currentUser.email.toLowerCase();
  const otherUser = targetEmail.value.trim().toLowerCase();

  if (!otherUser || otherUser === myEmail) {
    chatError.textContent = "Ingresa un correo diferente al tuyo.";
    return;
  }

  targetEmail.value = "";
  usersSuggestions.classList.add("hidden");
  openChat(otherUser);
});

async function openChat(otherUserEmail) {
  clearTimeout(typingTimeout);
  await setTypingStatus(false);
  cancelEditingMessage();
  contactAliasForm.classList.add("hidden");

  const myEmail = currentUser.email.toLowerCase();
  currentOtherUserEmail = otherUserEmail.toLowerCase();
  currentChatId = getChatId(myEmail, currentOtherUserEmail);
  markChatAsRead(currentChatId);

  const displayTitle = getContactLabel(currentOtherUserEmail);
  activeChatTitle.textContent = displayTitle;
  targetAvatar.textContent = displayTitle.charAt(0).toUpperCase();
  updateStatusText();
  updateArchiveButtonLabel();
  syncAudioAvailability();

  activeUserBox.classList.remove("hidden");
  noChatSelectedTitle.classList.add("hidden");
  messageForm.classList.remove("hidden");
  chatScreen.classList.add("chat-open");

  await setDoc(doc(db, "chats", currentChatId), {
    participants: [myEmail, currentOtherUserEmail],
    updatedAt: serverTimestamp()
  }, { merge: true });

  listenToMessages(currentChatId);
  if (!isLiteMode) listenToTyping(currentChatId);
  renderChatsList();
}

// EDITAR Y BORRAR MENSAJES
function startEditingMessage(msgId, currentText) {
  editingMessageId = msgId;
  messageInput.value = currentText;
  editMessagePreview.textContent = `Editando: "${currentText}"`;
  editMessageBar.classList.remove("hidden");
  messageInput.focus();
}

function cancelEditingMessage() {
  editingMessageId = null;
  editMessageBar.classList.add("hidden");
  editMessagePreview.textContent = "Editando mensaje...";
}

btnCancelEdit.addEventListener("click", () => {
  cancelEditingMessage();
  messageInput.value = "";
});

async function deleteMessage(messageId) {
  if (!currentChatId || !messageId) return;
  if (editingMessageId === messageId) cancelEditingMessage();
  try {
    await updateDoc(doc(db, "chats", currentChatId, "messages", messageId), {
      deleted: true,
      edited: false,
      audioBase64: "",
      text: "Mensaje eliminado"
    });
  } catch (err) {
    console.error("Error al eliminar mensaje:", err);
  }
}

function listenToMessages(chatId) {
  if (unsubscribeMessages) unsubscribeMessages();

  const myEmail = currentUser.email.toLowerCase();
  const q = query(collection(db, "chats", chatId, "messages"), orderBy("timestamp", "asc"));

  unsubscribeMessages = onSnapshot(q, (snapshot) => {
    messagesContainer.innerHTML = "";
    const queue = getQueue().filter((i) => i.chatId === chatId);

    if (snapshot.empty && queue.length === 0) {
      messagesContainer.innerHTML = '<div class="empty-state"><p>Sin mensajes todavía. Escribe el primero.</p></div>';
      return;
    }

    let lastDayLabel = "";

    snapshot.forEach((docSnap) => {
      const data = docSnap.data();
      const dayLabel = formatDayLabel(data.timestamp);

      if (dayLabel !== lastDayLabel) {
        lastDayLabel = dayLabel;
        const divider = document.createElement("div");
        divider.className = "date-divider";
        divider.textContent = dayLabel;
        messagesContainer.appendChild(divider);
      }

      const isMine = data.sender === myEmail;
      const isDeleted = Boolean(data.deleted);
      const isEdited = Boolean(data.edited) && !isDeleted;
      const isAudio = data.type === "audio" && data.audioBase64 && !isDeleted;

      const bubble = document.createElement("div");
      bubble.className = `message-bubble ${isMine ? "mine" : "other"} ${isDeleted ? "deleted" : ""}`;

      let bodyHtml = "";
      if (isDeleted) {
        bodyHtml = `<span class="message-text">Mensaje eliminado</span>`;
      } else if (isAudio) {
        bodyHtml = `<audio class="audio-player" controls preload="metadata" src="${data.audioBase64}"></audio>`;
      } else {
        const editedTag = isEdited ? " · editado" : "";
        bodyHtml = `<span class="message-text">${escapeHTML(data.text || "")}${escapeHTML(editedTag)}</span>`;
      }

      const actionsHtml = [];
      if (isMine && !isDeleted) {
        if (!isAudio) {
          actionsHtml.push(`<button type="button" class="msg-action-btn edit-btn" data-id="${docSnap.id}">Editar</button>`);
        }
        actionsHtml.push(`<button type="button" class="msg-action-btn delete-btn" data-id="${docSnap.id}">Borrar</button>`);
      }

      bubble.innerHTML = `
        ${bodyHtml}
        <div class="message-footer">
          ${actionsHtml.join("")}
          <span class="message-time">${formatTime(data.timestamp)}</span>
        </div>
      `;

      const editBtn = bubble.querySelector(".edit-btn");
      if (editBtn) {
        editBtn.addEventListener("click", () => startEditingMessage(docSnap.id, data.text || ""));
      }

      const delBtn = bubble.querySelector(".delete-btn");
      if (delBtn) {
        delBtn.addEventListener("click", () => deleteMessage(docSnap.id));
      }

      messagesContainer.appendChild(bubble);
    });

    queue.forEach((item) => {
      const pendingBubble = document.createElement("div");
      pendingBubble.className = "message-bubble mine pending";
      pendingBubble.innerHTML = `
        <span class="message-text">${escapeHTML(item.text)}</span>
        <div class="message-footer">
          <span class="message-time">Pendiente</span>
        </div>
      `;
      messagesContainer.appendChild(pendingBubble);
    });

    markChatAsRead(chatId);
    messagesContainer.scrollTop = messagesContainer.scrollHeight;
  });
}

// AUDIO SOLO EN MODO FULL
btnAudioRecord.addEventListener("click", async () => {
  if (isLiteMode || !currentChatId || !currentUser) return;

  if (!isRecordingAudio) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === "undefined") {
      chatError.textContent = "Este navegador no soporta grabación de audio.";
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      audioChunks = [];
      mediaRecorder = new MediaRecorder(stream, { audioBitsPerSecond: 20000 });

      mediaRecorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          audioChunks.push(event.data);
        }
      };

      mediaRecorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        isRecordingAudio = false;
        btnAudioRecord.classList.remove("recording");
        btnAudioRecord.textContent = "🎤";

        if (audioChunks.length === 0 || isLiteMode || !currentChatId) return;
        const mimeType = mediaRecorder.mimeType || "audio/webm";
        const blob = new Blob(audioChunks, { type: mimeType });

        if (blob.size > 750000) {
          chatError.textContent = "Audio muy largo para envío directo (graba notas cortas).";
          return;
        }

        const reader = new FileReader();
        reader.onloadend = async () => {
          const base64Audio = reader.result;
          const myEmail = currentUser.email.toLowerCase();
          try {
            await addDoc(collection(db, "chats", currentChatId, "messages"), {
              sender: myEmail,
              type: "audio",
              audioBase64: base64Audio,
              text: "Nota de voz",
              deleted: false,
              edited: false,
              timestamp: serverTimestamp()
            });
            await setDoc(doc(db, "chats", currentChatId), {
              lastMessage: "🎤 Nota de voz",
              lastSender: myEmail,
              updatedAt: serverTimestamp()
            }, { merge: true });
          } catch {
            chatError.textContent = "No se pudo enviar el audio en este momento.";
          }
        };
        reader.readAsDataURL(blob);
      };

      mediaRecorder.start();
      isRecordingAudio = true;
      btnAudioRecord.classList.add("recording");
      btnAudioRecord.textContent = "⏹";
      chatError.textContent = "";
    } catch {
      chatError.textContent = "Permiso de micrófono denegado o no disponible.";
    }
  } else if (mediaRecorder && mediaRecorder.state !== "inactive") {
    mediaRecorder.stop();
  }
});

// ESCRIBIENDO (SOLO EN MODO FULL)
async function setTypingStatus(isTyping) {
  if (!currentUser || !currentChatId || isLiteMode || !navigator.onLine) return;
  const myEmail = currentUser.email.toLowerCase();
  try {
    await setDoc(
      doc(db, "chats", currentChatId),
      {
        typing: {
          [myEmail]: Boolean(isTyping)
        }
      },
      { merge: true }
    );
  } catch {
    // Evita errores molestos si la señal cae mientras tecleas
  }
}

function listenToTyping(chatId) {
  if (unsubscribeTyping) {
    unsubscribeTyping();
    unsubscribeTyping = null;
  }
  if (isLiteMode) {
    updateStatusText();
    return;
  }

  unsubscribeTyping = onSnapshot(doc(db, "chats", chatId), (docSnap) => {
    if (!docSnap.exists() || !currentOtherUserEmail || isLiteMode || !navigator.onLine) {
      updateStatusText();
      return;
    }

    const data = docSnap.data();
    const isOtherTyping = Boolean(data.typing && data.typing[currentOtherUserEmail]);

    if (isOtherTyping) {
      activeChatStatus.textContent = "Escribiendo...";
      activeChatStatus.className = "status-text typing";
    } else {
      updateStatusText();
    }
  });
}

messageInput.addEventListener("input", async () => {
  if (!currentChatId || isLiteMode || !navigator.onLine) return;
  await setTypingStatus(true);
  clearTimeout(typingTimeout);
  typingTimeout = setTimeout(() => {
    setTypingStatus(false);
  }, 1500);
});

messageForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const text = messageInput.value.trim();
  if (!text || !currentChatId || !currentUser) return;

  const myEmail = currentUser.email.toLowerCase();
  messageInput.value = "";
  clearTimeout(typingTimeout);
  await setTypingStatus(false);

  if (editingMessageId) {
    const targetId = editingMessageId;
    cancelEditingMessage();
    try {
      await updateDoc(doc(db, "chats", currentChatId, "messages", targetId), {
        text,
        edited: true
      });
    } catch {
      chatError.textContent = "No se pudo guardar la edición.";
    }
    return;
  }

  if (!navigator.onLine) {
    const queue = getQueue();
    queue.push({ chatId: currentChatId, sender: myEmail, text });
    saveQueue(queue);
    listenToMessages(currentChatId);
    return;
  }

  try {
    await addDoc(collection(db, "chats", currentChatId, "messages"), {
      sender: myEmail,
      text,
      type: "text",
      deleted: false,
      edited: false,
      timestamp: serverTimestamp()
    });

    await setDoc(doc(db, "chats", currentChatId), {
      lastMessage: text,
      lastSender: myEmail,
      updatedAt: serverTimestamp()
    }, { merge: true });
  } catch {
    const queue = getQueue();
    queue.push({ chatId: currentChatId, sender: myEmail, text });
    saveQueue(queue);
    listenToMessages(currentChatId);
  }
});