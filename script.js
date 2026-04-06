let date = new Date();
let notes = JSON.parse(localStorage.getItem("notes")) || {};
let recurringTasks = JSON.parse(localStorage.getItem("recurringTasks")) || [];
let selectedDate = "";
let currentPreviewTask = null;
let editingTask = null;
let currentSearchQuery = "";

const hourValues = Array.from({ length: 24 }, (_, index) => String(index).padStart(2, "0"));
const minuteValues = Array.from({ length: 60 }, (_, index) => String(index).padStart(2, "0"));
const wheelTimers = {};
let wheelInitialized = false;
let draftHour = "";
let draftMinute = "";

function generateNoteId() {
  return `note-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function persistAll() {
  localStorage.setItem("notes", JSON.stringify(notes));
  localStorage.setItem("recurringTasks", JSON.stringify(recurringTasks));
}

function saveAll() {
  persistAll();
  renderHeroPreview();
  renderSearchResults(currentSearchQuery);
}

function formatDateKey(dateValue) {
  const year = dateValue.getFullYear();
  const month = String(dateValue.getMonth() + 1).padStart(2, "0");
  const day = String(dateValue.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function dateKeyToDate(dateKey) {
  const [year, month, day] = dateKey.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function getTodayKey() {
  return formatDateKey(new Date());
}

function formatLongDateLabel(dateKey) {
  const formatted = dateKeyToDate(dateKey).toLocaleDateString("ru-RU", {
    weekday: "long",
    day: "numeric",
    month: "long"
  });

  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

function formatShortDateLabel(dateKey) {
  const todayKey = getTodayKey();
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const tomorrowKey = formatDateKey(tomorrow);

  if (dateKey === todayKey) return "Сегодня";
  if (dateKey === tomorrowKey) return "Завтра";

  return dateKeyToDate(dateKey)
    .toLocaleDateString("ru-RU", { day: "numeric", month: "short" })
    .replace(".", "");
}

function getWeekdayLabel(dateKey) {
  return dateKeyToDate(dateKey).toLocaleDateString("ru-RU", { weekday: "long" });
}

function getWeeklyRepeatLabel(dateKey = selectedDate || getTodayKey()) {
  return `Каждый ${getWeekdayLabel(dateKey)}`;
}

function getRepeatLabel(value, dateKey = selectedDate || getTodayKey()) {
  if (value === "daily") return "Каждый день";
  if (value === "weekly") return getWeeklyRepeatLabel(dateKey);
  return "Один раз";
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function getTaskWord(count) {
  const lastTwoDigits = count % 100;
  const lastDigit = count % 10;

  if (lastTwoDigits >= 11 && lastTwoDigits <= 14) return "задач";
  if (lastDigit === 1) return "задача";
  if (lastDigit >= 2 && lastDigit <= 4) return "задачи";
  return "задач";
}

function getColorLabel(color) {
  const labels = {
    blue: "Учёба",
    green: "Личное",
    yellow: "Важно",
    red: "Срочно"
  };

  return labels[color] || "Задача";
}

function getPreviewStatus(note) {
  if (note.done) {
    return "уже выполнено";
  }

  if (note.time) {
    return "осталось сделать";
  }

  return "запланировано";
}

function normalizeSingleNote(note) {
  return {
    id: note && note.id ? String(note.id) : generateNoteId(),
    text: note && typeof note.text === "string" ? note.text : "",
    color: note && typeof note.color === "string" ? note.color : "blue",
    done: Boolean(note && note.done),
    time: note && typeof note.time === "string" ? note.time : ""
  };
}

function normalizeRecurringTask(task) {
  const recurrence = task && (task.recurrence === "daily" || task.recurrence === "weekly") ? task.recurrence : "daily";
  const weekday = Number.isInteger(task && task.weekday) ? task.weekday : dateKeyToDate(task && task.startDate ? task.startDate : getTodayKey()).getDay();
  const doneDates = Array.isArray(task && task.doneDates) ? Array.from(new Set(task.doneDates.filter(Boolean))) : [];

  return {
    id: task && task.id ? String(task.id) : generateNoteId(),
    text: task && typeof task.text === "string" ? task.text : "",
    color: task && typeof task.color === "string" ? task.color : "blue",
    time: task && typeof task.time === "string" ? task.time : "",
    recurrence,
    weekday,
    startDate: task && typeof task.startDate === "string" ? task.startDate : getTodayKey(),
    doneDates
  };
}

function ensureNotesShape() {
  let changed = false;
  const normalized = {};

  for (const [key, value] of Object.entries(notes)) {
    if (!Array.isArray(value) || !value.length) {
      changed = true;
      continue;
    }

    normalized[key] = value
      .map((note) => normalizeSingleNote(note))
      .filter((note) => note.text.trim());

    if (!normalized[key].length) {
      changed = true;
      delete normalized[key];
      continue;
    }
  }

  if (Object.keys(normalized).length !== Object.keys(notes).length) {
    changed = true;
  }

  notes = normalized;

  if (changed) {
    persistAll();
  }
}

function ensureRecurringShape() {
  const normalized = Array.isArray(recurringTasks)
    ? recurringTasks.map((task) => normalizeRecurringTask(task)).filter((task) => task.text.trim())
    : [];

  if (JSON.stringify(normalized) !== JSON.stringify(recurringTasks)) {
    recurringTasks = normalized;
    persistAll();
  } else {
    recurringTasks = normalized;
  }
}

function isRecurringTaskForDate(task, dateKey) {
  if (dateKey < task.startDate) {
    return false;
  }

  if (task.recurrence === "daily") {
    return true;
  }

  if (task.recurrence === "weekly") {
    return dateKeyToDate(dateKey).getDay() === task.weekday;
  }

  return false;
}

function buildRecurringOccurrence(task, dateKey) {
  return {
    id: `${task.id}::${dateKey}`,
    recurringId: task.id,
    text: task.text,
    color: task.color,
    done: task.doneDates.includes(dateKey),
    time: task.time,
    dateKey,
    isRecurring: true,
    recurrence: task.recurrence,
    weekday: task.weekday,
    startDate: task.startDate,
    _index: -1
  };
}

function getNotesForDate(key) {
  const singleNotes = (notes[key] || []).map((note, index) => ({
    id: note.id,
    text: note.text || "",
    color: note.color || "blue",
    done: Boolean(note.done),
    time: typeof note.time === "string" ? note.time : "",
    _index: index,
    dateKey: key,
    isRecurring: false,
    recurrence: "none"
  }));

  const recurringNotesForDay = recurringTasks
    .filter((task) => isRecurringTaskForDate(task, key))
    .map((task) => buildRecurringOccurrence(task, key));

  return [...singleNotes, ...recurringNotesForDay];
}

function getDayStats(dayNotes) {
  const total = dayNotes.length;
  const completed = dayNotes.filter((note) => note.done).length;
  const remaining = total - completed;
  return { total, completed, remaining };
}

function sortNotes(dayNotes) {
  return [...dayNotes].sort((a, b) => {
    if (a.done !== b.done) {
      return Number(a.done) - Number(b.done);
    }

    if (a.time && b.time) {
      return a.time.localeCompare(b.time) || a._index - b._index;
    }

    if (a.time) return -1;
    if (b.time) return 1;

    return a._index - b._index;
  });
}

function sortUpcomingNotes(items) {
  return [...items].sort((a, b) => {
    if (a.dateKey !== b.dateKey) {
      return a.dateKey.localeCompare(b.dateKey);
    }

    if (a.done !== b.done) {
      return Number(a.done) - Number(b.done);
    }

    if (a.time && b.time) {
      return a.time.localeCompare(b.time) || a._index - b._index;
    }

    if (a.time) return -1;
    if (b.time) return 1;

    return a._index - b._index;
  });
}

function collectUpcomingNotes(limit = 12, horizonDays = 45) {
  const today = new Date();
  const items = [];

  for (let offset = 0; offset < horizonDays; offset += 1) {
    const current = new Date(today);
    current.setDate(today.getDate() + offset);
    const key = formatDateKey(current);
    items.push(...getNotesForDate(key));
  }

  return sortUpcomingNotes(items).slice(0, limit);
}

function collectSearchableNotes(query, recurringDays = 120) {
  const normalizedQuery = query.trim().toLowerCase();
  const items = [];

  Object.keys(notes).forEach((key) => {
    getNotesForDate(key).forEach((note) => {
      const haystack = `${note.text} ${getColorLabel(note.color)} ${note.time} ${getRepeatLabel(note.recurrence, key)}`.toLowerCase();
      if (haystack.includes(normalizedQuery)) {
        items.push(note);
      }
    });
  });

  const today = new Date();
  for (let offset = 0; offset < recurringDays; offset += 1) {
    const current = new Date(today);
    current.setDate(today.getDate() + offset);
    const key = formatDateKey(current);

    recurringTasks.forEach((task) => {
      if (!isRecurringTaskForDate(task, key)) return;
      const note = buildRecurringOccurrence(task, key);
      const haystack = `${note.text} ${getColorLabel(note.color)} ${note.time} ${getRepeatLabel(note.recurrence, key)}`.toLowerCase();
      if (haystack.includes(normalizedQuery)) {
        items.push(note);
      }
    });
  }

  const uniqueMap = new Map();
  sortUpcomingNotes(items).forEach((note) => {
    uniqueMap.set(`${note.dateKey}::${note.id}`, note);
  });

  return Array.from(uniqueMap.values()).slice(0, 8);
}

function getNearestOpenTimedNote(dayNotes, key) {
  const timedOpenNotes = dayNotes.filter((note) => !note.done && note.time);

  if (!timedOpenNotes.length) {
    return null;
  }

  const sorted = sortNotes(timedOpenNotes);
  const todayKey = getTodayKey();

  if (key !== todayKey) {
    return sorted[0];
  }

  const now = new Date();
  const currentTime = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  const upcoming = sorted.find((note) => note.time >= currentTime);

  return upcoming || sorted[0];
}

function findNoteInfo(dateKey, noteId) {
  const singleIndex = (notes[dateKey] || []).findIndex((note) => note.id === noteId);

  if (singleIndex !== -1) {
    return {
      kind: "single",
      dateKey,
      index: singleIndex,
      note: getNotesForDate(dateKey).find((note) => note.id === noteId)
    };
  }

  const recurringId = String(noteId).includes("::") ? String(noteId).split("::")[0] : String(noteId);
  const taskIndex = recurringTasks.findIndex((task) => task.id === recurringId);

  if (taskIndex !== -1 && isRecurringTaskForDate(recurringTasks[taskIndex], dateKey)) {
    return {
      kind: "recurring",
      dateKey,
      taskIndex,
      note: buildRecurringOccurrence(recurringTasks[taskIndex], dateKey)
    };
  }

  return null;
}

function setNoteDoneState(info, nextValue) {
  if (!info) return;

  if (info.kind === "single") {
    notes[info.dateKey][info.index].done = nextValue;
    return;
  }

  const task = recurringTasks[info.taskIndex];
  const set = new Set(task.doneDates);
  if (nextValue) {
    set.add(info.dateKey);
  } else {
    set.delete(info.dateKey);
  }
  task.doneDates = Array.from(set).sort();
}

function deleteNoteByInfo(info) {
  if (!info) return;

  if (info.kind === "single") {
    notes[info.dateKey].splice(info.index, 1);
    if (!notes[info.dateKey].length) {
      delete notes[info.dateKey];
    }
    return;
  }

  recurringTasks.splice(info.taskIndex, 1);
}

function getRepeatPayload(value, dateKey) {
  if (value === "daily") {
    return { recurrence: "daily", weekday: dateKeyToDate(dateKey).getDay() };
  }

  if (value === "weekly") {
    return { recurrence: "weekly", weekday: dateKeyToDate(dateKey).getDay() };
  }

  return { recurrence: "none", weekday: dateKeyToDate(dateKey).getDay() };
}

function applyNoteUpdate(info, payload) {
  const repeatPayload = getRepeatPayload(payload.repeat, info.dateKey);

  if (info.kind === "single") {
    if (repeatPayload.recurrence === "none") {
      Object.assign(notes[info.dateKey][info.index], {
        text: payload.text,
        color: payload.color,
        time: payload.time
      });
      return;
    }

    const originalDone = Boolean(notes[info.dateKey][info.index].done);
    notes[info.dateKey].splice(info.index, 1);
    if (!notes[info.dateKey].length) {
      delete notes[info.dateKey];
    }

    recurringTasks.push({
      id: generateNoteId(),
      text: payload.text,
      color: payload.color,
      time: payload.time,
      recurrence: repeatPayload.recurrence,
      weekday: repeatPayload.weekday,
      startDate: info.dateKey,
      doneDates: originalDone ? [info.dateKey] : []
    });
    return;
  }

  if (repeatPayload.recurrence === "none") {
    const wasDone = recurringTasks[info.taskIndex].doneDates.includes(info.dateKey);
    recurringTasks.splice(info.taskIndex, 1);
    if (!notes[info.dateKey]) {
      notes[info.dateKey] = [];
    }
    notes[info.dateKey].push({
      id: generateNoteId(),
      text: payload.text,
      color: payload.color,
      time: payload.time,
      done: wasDone
    });
    return;
  }

  recurringTasks[info.taskIndex] = {
    ...recurringTasks[info.taskIndex],
    text: payload.text,
    color: payload.color,
    time: payload.time,
    recurrence: repeatPayload.recurrence,
    weekday: repeatPayload.weekday,
    startDate: info.dateKey
  };
}

function updateCategorySelectUI(value) {
  const input = document.getElementById("note-color");
  const trigger = document.getElementById("note-color-trigger");
  const normalizedValue = value || input.value || "blue";
  const label = getColorLabel(normalizedValue);

  input.value = normalizedValue;
  trigger.innerHTML = `
    <span class="custom-select-value">
      <span class="select-dot ${escapeHtml(normalizedValue)}"></span>
      <span>${escapeHtml(label)}</span>
    </span>
  `;

  document.querySelectorAll("#note-color-menu .custom-select-option").forEach((option) => {
    option.classList.toggle("active", option.dataset.value === normalizedValue);
  });
}

function updateRepeatSelectUI(value, dateKey = selectedDate || getTodayKey()) {
  const input = document.getElementById("note-repeat");
  const trigger = document.getElementById("note-repeat-trigger");
  const normalizedValue = value || input.value || "none";
  const label = getRepeatLabel(normalizedValue, dateKey);
  const weeklyOption = document.getElementById("repeat-weekly-option");

  input.value = normalizedValue;
  trigger.innerHTML = `
    <span class="custom-select-value">
      <span class="repeat-mark">↻</span>
      <span>${escapeHtml(label)}</span>
    </span>
  `;

  if (weeklyOption) {
    weeklyOption.querySelector("span:last-child").textContent = getWeeklyRepeatLabel(dateKey);
  }

  document.querySelectorAll("#note-repeat-menu .custom-select-option").forEach((option) => {
    option.classList.toggle("active", option.dataset.value === normalizedValue);
  });
}

function openCategoryMenu() {
  document.getElementById("category-select").classList.add("open");
}

function closeCategoryMenu() {
  document.getElementById("category-select").classList.remove("open");
}

function toggleCategoryMenu() {
  document.getElementById("category-select").classList.toggle("open");
  closeRepeatMenu();
}

function selectCategory(value) {
  updateCategorySelectUI(value);
  closeCategoryMenu();
}

function initializeCategorySelect() {
  const input = document.getElementById("note-color");
  if (!input) return;
  updateCategorySelectUI(input.value || "blue");
}

function openRepeatMenu() {
  document.getElementById("repeat-select").classList.add("open");
  updateRepeatSelectUI(document.getElementById("note-repeat").value || "none", selectedDate || getTodayKey());
}

function closeRepeatMenu() {
  document.getElementById("repeat-select").classList.remove("open");
}

function toggleRepeatMenu() {
  document.getElementById("repeat-select").classList.toggle("open");
  closeCategoryMenu();
}

function selectRepeat(value) {
  updateRepeatSelectUI(value, selectedDate || getTodayKey());
  closeRepeatMenu();
}

function initializeRepeatSelect() {
  const input = document.getElementById("note-repeat");
  if (!input) return;
  updateRepeatSelectUI(input.value || "none", getTodayKey());
}

function getTimeLabel(value) {
  return value || "Без времени";
}

function renderHeroPreview() {
  const list = document.getElementById("preview-list");
  const count = document.getElementById("preview-count");

  if (!list || !count) {
    return;
  }

  const upcomingNotes = collectUpcomingNotes(12, 45);
  count.innerText = `${upcomingNotes.length} ${getTaskWord(upcomingNotes.length)}`;

  if (!upcomingNotes.length) {
    list.innerHTML = `
      <div class="preview-empty">
        <strong>Вы ещё ничего не запланировали</strong>
        <p>Открой календарь и добавь первую задачу — ближайшие дела появятся здесь автоматически.</p>
      </div>
    `;
    return;
  }

  const visibleNotes = upcomingNotes.slice(0, 3);
  const activeIndex = visibleNotes.findIndex((note) => !note.done);

  list.innerHTML = visibleNotes.map((note, index) => `
    <button type="button" class="preview-item ${note.done ? "done" : ""} ${index === activeIndex ? "active" : ""}" data-date="${escapeHtml(note.dateKey)}" data-id="${escapeHtml(note.id)}">
      <span class="preview-time ${note.time ? "" : "empty"}">${escapeHtml(getTimeLabel(note.time))}</span>
      <div class="preview-main">
        <strong class="preview-title ${note.done ? "is-done" : ""}">${escapeHtml(note.text)}</strong>
        <p>${escapeHtml(formatShortDateLabel(note.dateKey))} · ${escapeHtml(getColorLabel(note.color))} · ${escapeHtml(getPreviewStatus(note))}</p>
      </div>
    </button>
  `).join("");

  list.querySelectorAll(".preview-item").forEach((item) => {
    item.addEventListener("click", () => {
      openTaskPreview(item.dataset.date, item.dataset.id);
    });
  });

  if (upcomingNotes.length > visibleNotes.length) {
    const hiddenCount = upcomingNotes.length - visibleNotes.length;
    list.innerHTML += `
      <div class="preview-more">И ещё ${hiddenCount} ${getTaskWord(hiddenCount)} впереди</div>
    `;
  }
}

function initializeScrollReveal() {
  const elements = Array.from(document.querySelectorAll(".reveal"));

  if (!elements.length) return;

  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !("IntersectionObserver" in window)) {
    elements.forEach((element) => element.classList.add("is-visible"));
    return;
  }

  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      entry.target.classList.add("is-visible");
      observer.unobserve(entry.target);
    });
  }, {
    threshold: 0.14,
    rootMargin: "0px 0px -40px 0px"
  });

  elements.forEach((element, index) => {
    element.style.setProperty("--reveal-delay", `${Math.min(index * 60, 240)}ms`);
    observer.observe(element);
  });
}

function openApp() {
  document.getElementById("app").classList.add("active");
  document.body.classList.add("app-open");
  document.querySelector(".header").style.display = "none";
  renderCalendar();
}

function closeApp() {
  document.getElementById("app").classList.remove("active");
  document.body.classList.remove("app-open");
  document.querySelector(".header").style.display = "flex";
  closeDayModal();
  clearTaskSearch();
}

function animateBar(element, percent) {
  if (!element) return;
  element.style.width = "0%";
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      element.style.width = `${Math.max(0, Math.min(100, percent))}%`;
    });
  });
}

function renderCalendar() {
  const calendar = document.getElementById("calendar");
  calendar.innerHTML = "";

  const year = date.getFullYear();
  const month = date.getMonth();

  document.getElementById("month-year").innerText = date.toLocaleString("ru", {
    month: "long",
    year: "numeric"
  });

  let firstDay = new Date(year, month, 1).getDay();
  firstDay = firstDay === 0 ? 7 : firstDay;

  const daysInMonth = new Date(year, month + 1, 0).getDate();

  for (let i = 1; i < firstDay; i += 1) {
    calendar.innerHTML += "<div></div>";
  }

  const todayKey = getTodayKey();

  for (let day = 1; day <= daysInMonth; day += 1) {
    const div = document.createElement("div");
    div.className = "day";

    const key = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    const dayNotes = getNotesForDate(key);
    const { total, remaining, completed } = getDayStats(dayNotes);
    const nearestNote = getNearestOpenTimedNote(dayNotes, key);
    const progressPercent = total ? Math.round((completed / total) * 100) : 0;

    if (remaining > 0) {
      if (remaining < 3) div.classList.add("low");
      else if (remaining < 6) div.classList.add("medium");
      else div.classList.add("high");
    } else if (total > 0) {
      div.classList.add("done-day");
    }

    const dots = dayNotes.slice(0, 4).map((note) => `<div class="dot ${note.color} ${note.done ? "done" : ""}"></div>`).join("");

    if (key === todayKey) {
      div.classList.add("today");
    }

    let countMarkup = "";
    if (total > 0) {
      if (remaining === 0) {
        countMarkup = '<span class="count success">Готово</span>';
      } else if (remaining !== total) {
        countMarkup = `<span class="count">${remaining}/${total}</span>`;
      } else {
        countMarkup = `<span class="count">${total}</span>`;
      }
    }

    const nearestMarkup = nearestNote ? `
      <div class="day-next-task">
        <span class="day-next-label">Ближайшая задача</span>
        <div class="day-next-meta">
          <span class="day-next-time">${escapeHtml(nearestNote.time)}</span>
          <span class="day-next-text ${nearestNote.done ? "is-done" : ""}">${escapeHtml(nearestNote.text)}</span>
        </div>
      </div>
    ` : "";

    const progressMarkup = total ? `
      <div class="day-progress-mini">
        <span class="day-progress-fill" data-progress="${progressPercent}"></span>
      </div>
    ` : "";

    div.innerHTML = `
      <div class="day-header">
        <span class="day-number">${day}</span>
        ${countMarkup}
      </div>
      ${nearestMarkup}
      ${progressMarkup}
      <div class="dots">${dots}</div>
    `;

    div.onclick = () => openModal(key, day);
    calendar.appendChild(div);

    const bar = div.querySelector(".day-progress-fill");
    if (bar) {
      animateBar(bar, progressPercent);
    }
  }

  updateStats();
}

function getMonthNotes(year, month) {
  const items = [];
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  for (let day = 1; day <= daysInMonth; day += 1) {
    const key = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    items.push(...getNotesForDate(key));
  }

  return items;
}

function prevMonth() {
  date.setMonth(date.getMonth() - 1);
  renderCalendar();
}

function nextMonth() {
  date.setMonth(date.getMonth() + 1);
  renderCalendar();
}

function resetNoteForm() {
  editingTask = null;
  document.getElementById("note-input").value = "";
  updateTimeInput("");
  updateCategorySelectUI("blue");
  updateRepeatSelectUI("none", selectedDate || getTodayKey());
  document.getElementById("add-note-btn").textContent = "Добавить";
  document.getElementById("edit-cancel-btn").classList.remove("active");
  closeTimePicker();
  closeCategoryMenu();
  closeRepeatMenu();
}

function openModal(key, day) {
  selectedDate = key;
  document.getElementById("modal").style.display = "flex";
  document.getElementById("selected-day").innerText = `День ${day}`;
  updateRepeatSelectUI(document.getElementById("note-repeat").value || "none", key);
  resetNoteForm();
  renderNotes();
}

function closeDayModal() {
  document.getElementById("modal").style.display = "none";
  resetNoteForm();
}

function startEditNote(dateKey, noteId) {
  const info = findNoteInfo(dateKey, noteId);
  if (!info) return;

  editingTask = { kind: info.kind, dateKey, id: noteId };
  document.getElementById("note-input").value = info.note.text;
  updateTimeInput(info.note.time || "");
  updateCategorySelectUI(info.note.color || "blue");
  updateRepeatSelectUI(info.note.recurrence || "none", dateKey);
  document.getElementById("add-note-btn").textContent = info.kind === "recurring" ? "Сохранить серию" : "Сохранить";
  document.getElementById("edit-cancel-btn").classList.add("active");
  closeCategoryMenu();
  closeRepeatMenu();
  closeTimePicker();
  document.getElementById("note-input").focus();
  renderNotes();
}

function cancelEditing() {
  resetNoteForm();
  renderNotes();
}

function addNote() {
  const input = document.getElementById("note-input");
  const timeInput = document.getElementById("note-time");
  const color = document.getElementById("note-color").value;
  const repeat = document.getElementById("note-repeat").value || "none";
  const text = input.value.trim();
  const time = timeInput.value;

  if (!text) return;

  if (editingTask) {
    const info = findNoteInfo(editingTask.dateKey, editingTask.id);
    if (!info) {
      cancelEditing();
      return;
    }

    applyNoteUpdate(info, { text, color, time, repeat });
    saveAll();
    renderCalendar();

    if (currentPreviewTask && currentPreviewTask.dateKey === editingTask.dateKey && currentPreviewTask.id === editingTask.id) {
      if (repeat === "none" && info.kind === "recurring") {
        closeTaskPreview();
      } else {
        updateTaskPreview();
      }
    }

    resetNoteForm();
    renderNotes();
    return;
  }

  const repeatPayload = getRepeatPayload(repeat, selectedDate);

  if (repeatPayload.recurrence === "none") {
    if (!notes[selectedDate]) {
      notes[selectedDate] = [];
    }

    notes[selectedDate].push({
      id: generateNoteId(),
      text,
      color,
      time,
      done: false
    });
  } else {
    recurringTasks.push({
      id: generateNoteId(),
      text,
      color,
      time,
      recurrence: repeatPayload.recurrence,
      weekday: repeatPayload.weekday,
      startDate: selectedDate,
      doneDates: []
    });
  }

  saveAll();
  renderCalendar();
  resetNoteForm();
  renderNotes();
}

function toggleNote(noteId) {
  const info = findNoteInfo(selectedDate, noteId);
  if (!info) return;

  setNoteDoneState(info, !Boolean(info.note.done));
  saveAll();
  renderNotes();
  renderCalendar();

  if (currentPreviewTask && currentPreviewTask.dateKey === selectedDate && currentPreviewTask.id === noteId) {
    updateTaskPreview();
  }
}

function deleteNote(noteId) {
  const info = findNoteInfo(selectedDate, noteId);
  if (!info) return;

  if (editingTask && editingTask.dateKey === selectedDate && editingTask.id === noteId) {
    cancelEditing();
  }

  if (currentPreviewTask && currentPreviewTask.dateKey === selectedDate && currentPreviewTask.id === noteId) {
    closeTaskPreview();
  }

  deleteNoteByInfo(info);
  saveAll();
  renderNotes();
  renderCalendar();
}

function renderNotes() {
  const list = document.getElementById("notes-list");
  const progress = document.getElementById("day-progress");
  const progressBar = document.getElementById("day-progress-bar");
  const dayNotes = getNotesForDate(selectedDate);
  const orderedNotes = sortNotes(dayNotes);
  const { total, completed, remaining } = getDayStats(dayNotes);
  const progressPercent = total ? Math.round((completed / total) * 100) : 0;

  list.innerHTML = "";

  if (!total) {
    progress.innerText = "На этот день пока нет задач.";
    animateBar(progressBar, 0);
    return;
  }

  progress.innerText = remaining === 0
    ? `Все задачи на этот день выполнены. ${completed} из ${total}`
    : `Осталось выполнить: ${remaining} из ${total}`;
  animateBar(progressBar, progressPercent);

  orderedNotes.forEach((note) => {
    const div = document.createElement("div");
    const isEditingThis = editingTask && editingTask.dateKey === selectedDate && editingTask.id === note.id;
    div.className = `note ${note.done ? "done" : ""} ${isEditingThis ? "is-editing" : ""}`;
    div.dataset.color = note.color;

    const repeatBadge = note.isRecurring
      ? `<span class="note-repeat-badge">${escapeHtml(getRepeatLabel(note.recurrence, selectedDate))}</span>`
      : "";

    div.innerHTML = `
      <label class="note-check" aria-label="Отметить задачу выполненной">
        <input type="checkbox" ${note.done ? "checked" : ""} onchange="toggleNote('${escapeHtml(note.id)}')">
        <span class="custom-check"></span>
      </label>
      <button type="button" class="note-body" onclick="startEditNote('${escapeHtml(selectedDate)}', '${escapeHtml(note.id)}')">
        <span class="note-text">${escapeHtml(note.text)}</span>
        <span class="note-meta-row">
          ${note.time ? `<span class="note-time">${escapeHtml(note.time)}</span>` : ""}
          ${repeatBadge}
        </span>
      </button>
      <button class="note-delete" title="${note.isRecurring ? "Удалить серию" : "Удалить задачу"}" onclick="deleteNote('${escapeHtml(note.id)}')">✖</button>
    `;

    list.appendChild(div);
  });
}

function updateStats() {
  const monthNotes = getMonthNotes(date.getFullYear(), date.getMonth());
  const total = monthNotes.length;
  const completed = monthNotes.filter((note) => note.done).length;
  const remaining = total - completed;
  document.getElementById("stats").innerText = `В этом месяце: ${total} • Осталось: ${remaining} • Выполнено: ${completed}`;
}

function handleQuickAdd(event) {
  if (event.key === "Enter") {
    addNote();
  }
}

function handleTaskSearch() {
  currentSearchQuery = document.getElementById("task-search").value.trim();
  renderSearchResults(currentSearchQuery);
}

function clearTaskSearch() {
  const input = document.getElementById("task-search");
  input.value = "";
  currentSearchQuery = "";
  renderSearchResults("");
}

function renderSearchResults(query = "") {
  const resultsBox = document.getElementById("search-results");
  const clearButton = document.getElementById("task-search-clear");

  if (!resultsBox || !clearButton) return;

  clearButton.classList.toggle("active", Boolean(query));

  if (!query) {
    resultsBox.classList.remove("active");
    resultsBox.innerHTML = "";
    return;
  }

  const matches = collectSearchableNotes(query);
  resultsBox.classList.add("active");

  if (!matches.length) {
    resultsBox.innerHTML = `
      <div class="search-empty">По запросу «${escapeHtml(query)}» ничего не найдено.</div>
    `;
    return;
  }

  resultsBox.innerHTML = matches.map((note) => `
    <button type="button" class="search-result-item" data-date="${escapeHtml(note.dateKey)}" data-id="${escapeHtml(note.id)}">
      <div>
        <strong class="search-result-title ${note.done ? "is-done" : ""}">${escapeHtml(note.text)}</strong>
        <p>${escapeHtml(formatLongDateLabel(note.dateKey))} · ${escapeHtml(getColorLabel(note.color))}${note.isRecurring ? ` · ${escapeHtml(getRepeatLabel(note.recurrence, note.dateKey))}` : ""}</p>
      </div>
      <span class="search-result-time">${escapeHtml(getTimeLabel(note.time))}</span>
    </button>
  `).join("");

  resultsBox.querySelectorAll(".search-result-item").forEach((item) => {
    item.addEventListener("click", () => {
      openTaskPreview(item.dataset.date, item.dataset.id);
    });
  });
}

function initializeTimePicker() {
  if (wheelInitialized) return;
  populateWheel("hour-wheel", hourValues, "hour");
  populateWheel("minute-wheel", minuteValues, "minute");
  wheelInitialized = true;
  syncDraftTimeFromValue("");
}

function populateWheel(listId, values, type) {
  const list = document.getElementById(listId);

  values.forEach((value) => {
    const item = document.createElement("button");
    item.type = "button";
    item.className = "wheel-item";
    item.dataset.value = value;
    item.innerText = value;
    item.onclick = () => setDraftWheelValue(type, value, true);
    list.appendChild(item);
  });

  list.addEventListener("scroll", () => handleWheelScroll(type));
}

function handleWheelScroll(type) {
  clearTimeout(wheelTimers[type]);
  wheelTimers[type] = setTimeout(() => {
    const list = document.getElementById(type === "hour" ? "hour-wheel" : "minute-wheel");
    const items = Array.from(list.querySelectorAll(".wheel-item"));
    const listRect = list.getBoundingClientRect();
    const center = listRect.top + listRect.height / 2;

    let nearestItem = items[0];
    let nearestDistance = Number.POSITIVE_INFINITY;

    items.forEach((item) => {
      const rect = item.getBoundingClientRect();
      const itemCenter = rect.top + rect.height / 2;
      const distance = Math.abs(center - itemCenter);

      if (distance < nearestDistance) {
        nearestDistance = distance;
        nearestItem = item;
      }
    });

    if (nearestItem) {
      setDraftWheelValue(type, nearestItem.dataset.value, false);
    }
  }, 90);
}

function getDefaultDraftTime() {
  const now = new Date();
  return {
    hour: String(now.getHours()).padStart(2, "0"),
    minute: String(now.getMinutes()).padStart(2, "0")
  };
}

function syncDraftTimeFromValue(value) {
  if (value) {
    const [hour, minute] = value.split(":");
    draftHour = hour || "00";
    draftMinute = minute || "00";
  } else {
    const defaults = getDefaultDraftTime();
    draftHour = defaults.hour;
    draftMinute = defaults.minute;
  }

  updateWheelSelectionUI();
}

function setDraftWheelValue(type, value, shouldScroll) {
  if (type === "hour") {
    draftHour = value;
  } else {
    draftMinute = value;
  }

  updateWheelSelectionUI();

  if (shouldScroll) {
    scrollWheelToValue(type, value);
  }
}

function updateWheelSelectionUI() {
  document.querySelectorAll("#hour-wheel .wheel-item").forEach((item) => {
    item.classList.toggle("selected", item.dataset.value === draftHour);
  });

  document.querySelectorAll("#minute-wheel .wheel-item").forEach((item) => {
    item.classList.toggle("selected", item.dataset.value === draftMinute);
  });
}

function scrollWheelToValue(type, value) {
  const list = document.getElementById(type === "hour" ? "hour-wheel" : "minute-wheel");
  const item = list.querySelector(`.wheel-item[data-value="${value}"]`);

  if (item) {
    item.scrollIntoView({ block: "center", behavior: "smooth" });
  }
}

function openTimePicker() {
  initializeTimePicker();
  const currentValue = document.getElementById("note-time").value;
  syncDraftTimeFromValue(currentValue);
  document.getElementById("time-picker-panel").classList.add("active");
  scrollWheelToValue("hour", draftHour);
  scrollWheelToValue("minute", draftMinute);
}

function closeTimePicker() {
  document.getElementById("time-picker-panel").classList.remove("active");
}

function toggleTimePicker() {
  const panel = document.getElementById("time-picker-panel");
  if (panel.classList.contains("active")) {
    closeTimePicker();
    return;
  }
  openTimePicker();
  closeCategoryMenu();
  closeRepeatMenu();
}

function updateTimeInput(value) {
  const timeInput = document.getElementById("note-time");
  const trigger = document.getElementById("time-trigger");

  timeInput.value = value;
  trigger.innerText = value ? `Время: ${value}` : "Выбрать время";
  trigger.classList.toggle("has-value", Boolean(value));
}

function applySelectedTime() {
  const value = `${draftHour || "00"}:${draftMinute || "00"}`;
  updateTimeInput(value);
  closeTimePicker();
  closeCategoryMenu();
  closeRepeatMenu();
}

function clearSelectedTime() {
  updateTimeInput("");
  syncDraftTimeFromValue("");
  closeTimePicker();
  closeCategoryMenu();
  closeRepeatMenu();
}

function openTaskPreview(dateKey, noteId) {
  currentPreviewTask = { dateKey, id: noteId };
  updateTaskPreview();
  document.getElementById("task-preview-modal").style.display = "flex";
}

function updateTaskPreview() {
  if (!currentPreviewTask) return;

  const info = findNoteInfo(currentPreviewTask.dateKey, currentPreviewTask.id);
  if (!info) {
    closeTaskPreview();
    return;
  }

  const { note, dateKey } = info;
  const title = document.getElementById("task-preview-title");
  const dateEl = document.getElementById("task-preview-date");
  const categoryEl = document.getElementById("task-preview-category");
  const metaEl = document.getElementById("task-preview-meta");
  const statusEl = document.getElementById("task-preview-status-text");
  const toggle = document.getElementById("task-preview-toggle");

  title.textContent = note.text;
  title.classList.toggle("is-done", note.done);
  dateEl.textContent = formatLongDateLabel(dateKey);
  categoryEl.textContent = getColorLabel(note.color);
  categoryEl.dataset.color = note.color;
  metaEl.textContent = `${note.time ? `Время: ${note.time}` : "Без времени"}${note.isRecurring ? ` · ${getRepeatLabel(note.recurrence, dateKey)}` : ""}`;
  statusEl.textContent = note.done ? "Задача уже выполнена" : "Можно отметить задачу выполненной прямо здесь";
  toggle.checked = note.done;
}

function closeTaskPreview() {
  document.getElementById("task-preview-modal").style.display = "none";
  currentPreviewTask = null;
}

function togglePreviewTaskDone() {
  if (!currentPreviewTask) return;

  const info = findNoteInfo(currentPreviewTask.dateKey, currentPreviewTask.id);
  if (!info) {
    closeTaskPreview();
    return;
  }

  setNoteDoneState(info, !Boolean(info.note.done));
  saveAll();
  renderCalendar();

  if (selectedDate === info.dateKey && document.getElementById("modal").style.display === "flex") {
    renderNotes();
  }

  updateTaskPreview();
}

function openPreviewTaskDay() {
  if (!currentPreviewTask) return;

  const info = findNoteInfo(currentPreviewTask.dateKey, currentPreviewTask.id);
  if (!info) {
    closeTaskPreview();
    return;
  }

  const targetDate = dateKeyToDate(info.dateKey);
  date = new Date(targetDate.getFullYear(), targetDate.getMonth(), 1);
  openApp();
  closeTaskPreview();
  openModal(info.dateKey, targetDate.getDate());
}

document.getElementById("modal").onclick = (event) => {
  if (event.target.id === "modal") {
    closeDayModal();
  }
};

document.getElementById("task-preview-modal").onclick = (event) => {
  if (event.target.id === "task-preview-modal") {
    closeTaskPreview();
  }
};

document.addEventListener("click", (event) => {
  const panel = document.getElementById("time-picker-panel");
  const shell = document.querySelector(".time-picker-shell");
  const categorySelect = document.getElementById("category-select");
  const repeatSelect = document.getElementById("repeat-select");

  if (panel && shell && panel.classList.contains("active") && !shell.contains(event.target)) {
    closeTimePicker();
  }

  if (categorySelect && categorySelect.classList.contains("open") && !categorySelect.contains(event.target)) {
    closeCategoryMenu();
  }

  if (repeatSelect && repeatSelect.classList.contains("open") && !repeatSelect.contains(event.target)) {
    closeRepeatMenu();
  }
});

document.getElementById("note-input").addEventListener("keydown", handleQuickAdd);
document.getElementById("task-search").addEventListener("input", handleTaskSearch);

ensureNotesShape();
ensureRecurringShape();
initializeTimePicker();
initializeCategorySelect();
initializeRepeatSelect();
updateTimeInput("");
renderHeroPreview();
initializeScrollReveal();
