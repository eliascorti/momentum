(() => {
  "use strict";

  const STORAGE_KEY = "momentum.data";
  const DATA_VERSION = 3;
  const CATEGORIES = ["General", "Salud", "Disciplina", "Estudio", "Trabajo"];
  const ROUTES = {
    today: ["Tu espacio diario", "Hoy"],
    stats: ["Entendé tu progreso", "Estadísticas"],
    calendar: ["Tu constancia de un vistazo", "Calendario"],
    history: ["Cada día cuenta", "Historial"],
    habits: ["Construí tu sistema", "Hábitos"],
    spaces: ["Organizá tus áreas", "Espacios"],
    settings: ["Momentum a tu manera", "Configuración"]
  };
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

  let state = loadState();
  let route = location.hash.slice(1) || "today";
  let calendarCursor = startOfMonth(new Date());
  let habitFilter = { search: "", category: "Todas", folderId: "all", status: "active", sort: "priority" };
  let historyFilter = { date: "", category: "Todas" };
  let confirmCallback = null;
  let toastTimer = null;

  const view = $("#view");
  const habitDialog = $("#habitDialog");
  const habitForm = $("#habitForm");
  const folderDialog = $("#folderDialog");
  const folderForm = $("#folderForm");
  const dayDialog = $("#dayDialog");
  const confirmDialog = $("#confirmDialog");

  init();

  function init() {
    reconcileDate();
    populateCategories();
    bindGlobalEvents();
    applyTheme();
    navigate(route);
    setInterval(reconcileDate, 60_000);
  }

  function defaultState() {
    return {
      version: DATA_VERSION,
      lastOpenedDate: todayKey(),
      habits: [],
      folders: [],
      records: {},
      settings: {
        theme: "dark",
        streakRule: "eighty",
        notifications: false,
        motivation: true,
        userName: ""
      }
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultState();
      return migrateAndValidate(JSON.parse(raw));
    } catch (error) {
      console.warn("Momentum: datos locales inválidos.", error);
      return defaultState();
    }
  }

  function migrateAndValidate(data) {
    if (!data || typeof data !== "object") throw new Error("Formato inválido");
    const base = defaultState();
    const migrated = {
      ...base,
      ...data,
      version: DATA_VERSION,
      habits: Array.isArray(data.habits) ? data.habits.filter(validHabit).map(normalizeHabit) : [],
      folders: Array.isArray(data.folders) ? data.folders.filter(validFolder).map(normalizeFolder) : [],
      records: data.records && typeof data.records === "object" && !Array.isArray(data.records) ? data.records : {},
      settings: { ...base.settings, ...(data.settings || {}) }
    };
    migrated.records = Object.fromEntries(
      Object.entries(migrated.records)
        .filter(([date, record]) => isDateKey(date) && record && typeof record === "object")
        .map(([date, record]) => [date, normalizeRecord(date, record)])
    );
    const folderIds = new Set(migrated.folders.map(folder => folder.id));
    migrated.habits.forEach(habit => {
      if (habit.folderId && !folderIds.has(habit.folderId)) habit.folderId = null;
    });
    return migrated;
  }

  function validHabit(habit) {
    return habit && typeof habit.id === "string" && typeof habit.name === "string";
  }

  function validFolder(folder) {
    return folder && typeof folder.id === "string" && typeof folder.name === "string";
  }

  function normalizeFolder(folder) {
    return {
      id: folder.id,
      name: folder.name.trim().slice(0, 40) || "Espacio",
      icon: String(folder.icon || "📁").slice(0, 4),
      color: /^#[0-9a-f]{6}$/i.test(folder.color) ? folder.color : "#8b5cf6",
      createdAt: folder.createdAt || new Date().toISOString()
    };
  }

  function normalizeHabit(habit) {
    return {
      id: habit.id,
      name: habit.name.slice(0, 60),
      category: CATEGORIES.includes(habit.category) ? habit.category : "General",
      folderId: typeof habit.folderId === "string" && habit.folderId ? habit.folderId : null,
      frequency: ["daily", "specific", "weekly"].includes(habit.frequency) ? habit.frequency : "daily",
      days: Array.isArray(habit.days) ? habit.days.map(Number).filter(day => day >= 0 && day <= 6) : [],
      timesPerWeek: clamp(Number(habit.timesPerWeek) || 3, 1, 7),
      type: habit.type === "numeric" ? "numeric" : "boolean",
      target: Math.max(.01, Number(habit.target) || 1),
      unit: String(habit.unit || ""),
      color: /^#[0-9a-f]{6}$/i.test(habit.color) ? habit.color : "#8b5cf6",
      icon: String(habit.icon || "✓").slice(0, 4),
      priority: ["low", "medium", "high"].includes(habit.priority) ? habit.priority : "medium",
      status: ["active", "paused", "archived"].includes(habit.status) ? habit.status : "active",
      createdAt: isDateKey(habit.createdAt) ? habit.createdAt : todayKey(),
      updatedAt: habit.updatedAt || new Date().toISOString()
    };
  }

  function normalizeRecord(date, record) {
    const entries = {};
    if (record.entries && typeof record.entries === "object") {
      Object.entries(record.entries).forEach(([id, entry]) => {
        if (!entry || typeof entry !== "object") return;
        entries[id] = {
          habitId: id,
          name: String(entry.name || "Hábito"),
          category: CATEGORIES.includes(entry.category) ? entry.category : "General",
          priority: ["low", "medium", "high"].includes(entry.priority) ? entry.priority : "medium",
          type: entry.type === "numeric" ? "numeric" : "boolean",
          target: Math.max(.01, Number(entry.target) || 1),
          unit: String(entry.unit || ""),
          value: Math.max(0, Number(entry.value) || 0),
          status: ["pending", "complete", "failed", "skipped"].includes(entry.status) ? entry.status : "pending"
        };
      });
    }
    return { date, entries, note: String(record.note || ""), mood: String(record.mood || ""), finalized: Boolean(record.finalized) };
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (error) {
      showToast("No se pudieron guardar los cambios.");
      console.error(error);
    }
  }

  function bindGlobalEvents() {
    $$("[data-route]").forEach(button => button.addEventListener("click", () => navigate(button.dataset.route)));
    $("#quickAdd").addEventListener("click", () => openHabitDialog());
    $("#themeToggle").addEventListener("click", toggleTheme);
    $$("[data-close]").forEach(button => button.addEventListener("click", () => button.closest("dialog").close()));
    habitForm.addEventListener("submit", saveHabitFromForm);
    folderForm.addEventListener("submit", saveFolderFromForm);
    $("#habitFrequency").addEventListener("change", updateHabitFormVisibility);
    $("#habitType").addEventListener("change", updateHabitFormVisibility);
    $("#confirmCancel").addEventListener("click", () => confirmDialog.close());
    $("#confirmAccept").addEventListener("click", () => {
      if (confirmCallback) confirmCallback();
      confirmDialog.close();
      confirmCallback = null;
    });
    $("#importFile").addEventListener("change", importData);
    window.addEventListener("hashchange", () => navigate(location.hash.slice(1) || "today", false));
    window.addEventListener("focus", reconcileDate);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) reconcileDate(); });
    [habitDialog, folderDialog, dayDialog, confirmDialog].forEach(dialog => dialog.addEventListener("click", event => {
      if (event.target === dialog) dialog.close();
    }));
  }

  function navigate(next, updateHash = true) {
    route = ROUTES[next] ? next : "today";
    if (updateHash) history.replaceState(null, "", `#${route}`);
    $("#pageEyebrow").textContent = ROUTES[route][0];
    $("#pageTitle").textContent = ROUTES[route][1];
    $$("[data-route]").forEach(button => button.classList.toggle("active", button.dataset.route === route));
    render();
  }

  function render() {
    ensureTodayRecord();
    const renderers = { today: renderToday, stats: renderStats, calendar: renderCalendar, history: renderHistory, habits: renderHabits, spaces: renderSpaces, settings: renderSettings };
    renderers[route]();
    $("#sideStreak").textContent = `${generalStreaks().current} días`;
  }

  function reconcileDate() {
    const today = todayKey();
    if (state.lastOpenedDate !== today) {
      if (state.lastOpenedDate && state.records[state.lastOpenedDate]) {
        finalizeRecord(state.lastOpenedDate);
      }
      state.lastOpenedDate = today;
      ensureTodayRecord();
      saveState();
      if (view) render();
      showToast("Nuevo día, nuevo impulso.");
    } else {
      ensureTodayRecord();
    }
  }

  function ensureTodayRecord() {
    const date = todayKey();
    if (!state.records[date]) state.records[date] = { date, entries: {}, note: "", mood: "", finalized: false };
    const record = state.records[date];
    dueHabits(date).forEach(habit => {
      if (!record.entries[habit.id]) record.entries[habit.id] = snapshotEntry(habit);
    });
    saveState();
    return record;
  }

  function finalizeRecord(date) {
    const record = state.records[date];
    if (!record || record.finalized) return;
    Object.values(record.entries).forEach(entry => {
      if (entry.status === "pending") entry.status = "failed";
    });
    record.finalized = true;
  }

  function snapshotEntry(habit) {
    return {
      habitId: habit.id,
      name: habit.name,
      category: habit.category,
      priority: habit.priority,
      type: habit.type,
      target: habit.target,
      unit: habit.unit,
      value: 0,
      status: "pending"
    };
  }

  function dueHabits(date) {
    const target = parseDate(date);
    return state.habits.filter(habit => {
      if (habit.status !== "active" || habit.createdAt > date) return false;
      if (habit.frequency === "daily" || habit.frequency === "weekly") return true;
      return habit.days.includes(target.getDay());
    });
  }

  function renderToday() {
    const date = todayKey();
    const record = state.records[date];
    const entries = Object.values(record.entries);
    const metrics = recordMetrics(record);
    const streak = generalStreaks();
    const greeting = getGreeting();
    const name = state.settings.userName ? `, ${escapeHtml(state.settings.userName)}` : "";
    view.innerHTML = `
      <div class="hero-grid">
        <article class="card score-card">
          <p class="eyebrow">${greeting}${name}</p>
          <div class="score-row">
            <div class="score">${metrics.score}<small>%</small></div>
            <p class="score-copy">${motivation(metrics.score, entries.length)}</p>
          </div>
          <div class="progress-track"><div class="progress-fill" style="width:${metrics.score}%"></div></div>
          <p class="muted">${metrics.completed} cumplidos · ${metrics.pending} pendientes · ${metrics.skipped} omitidos</p>
        </article>
        <article class="card streak-card">
          <span class="streak-icon">🔥</span>
          <div><div class="streak-number">${streak.current}</div><strong>días de racha</strong><p class="muted">Tu mejor racha: ${streak.best} días</p></div>
        </article>
      </div>
      <div class="section-head">
        <div><h2>Hábitos de hoy</h2><p>${formatLongDate(date)}</p></div>
        <span class="badge">${metrics.completed}/${metrics.total} listos</span>
      </div>
      ${entries.length ? `<div class="habit-list">${entries.map(entry => todayHabitHtml(entry)).join("")}</div>` : emptyHtml("🌱", "Tu primer hábito empieza acá", "Creá un hábito pequeño y concreto para empezar a construir impulso.", "Crear hábito")}
      <div class="daily-meta">
        <article class="card">
          <strong>¿Cómo te sentís hoy?</strong>
          <div class="mood-picker">${["😞","😕","😐","🙂","🤩"].map(mood => `<button data-mood="${mood}" class="${record.mood === mood ? "active" : ""}">${mood}</button>`).join("")}</div>
        </article>
        <article class="card">
          <label class="field"><strong>Nota del día</strong><textarea id="dailyNote" maxlength="500" placeholder="Una reflexión breve...">${escapeHtml(record.note)}</textarea></label>
        </article>
      </div>`;
    bindTodayEvents();
  }

  function todayHabitHtml(entry) {
    const habit = state.habits.find(item => item.id === entry.habitId);
    const color = habit?.color || "#8b5cf6";
    const icon = habit?.icon || "✓";
    const progress = entry.type === "numeric" ? clamp(Math.round(entry.value / entry.target * 100), 0, 100) : 0;
    return `<article class="habit-row" style="--habit-color:${color}">
      <div class="habit-icon">${escapeHtml(icon)}</div>
      <div class="habit-main">
        <div class="habit-name">${escapeHtml(entry.name)} ${entry.priority === "high" ? '<span class="badge high">Prioritario</span>' : ""}</div>
        <div class="habit-meta">${escapeHtml(entry.category)}${entry.type === "numeric" ? ` · ${entry.value}/${entry.target} ${escapeHtml(entry.unit)} · ${progress}%` : ""}</div>
      </div>
      <div class="habit-actions">
        ${entry.type === "numeric" ? `<div class="numeric-control"><input data-value="${entry.habitId}" type="number" min="0" step="0.01" value="${entry.value}" aria-label="Valor de ${escapeHtml(entry.name)}"><span class="muted">${escapeHtml(entry.unit)}</span></div>` : ""}
        <button class="state-button complete ${entry.status === "complete" ? "active" : ""}" data-state="complete" data-id="${entry.habitId}" title="Cumplido">✓</button>
        <button class="state-button failed ${entry.status === "failed" ? "active" : ""}" data-state="failed" data-id="${entry.habitId}" title="No cumplido">×</button>
        <button class="state-button skipped ${entry.status === "skipped" ? "active" : ""}" data-state="skipped" data-id="${entry.habitId}" title="Omitir">—</button>
        <button class="state-button delete-icon" data-quick-delete="${entry.habitId}" title="Eliminar hábito" aria-label="Eliminar ${escapeHtml(entry.name)}">⌫</button>
      </div>
    </article>`;
  }

  function bindTodayEvents() {
    $$("[data-state]", view).forEach(button => button.addEventListener("click", () => {
      const entry = state.records[todayKey()].entries[button.dataset.id];
      entry.status = entry.status === button.dataset.state ? "pending" : button.dataset.state;
      if (entry.type === "numeric" && entry.status === "complete" && entry.value < entry.target) entry.value = entry.target;
      saveState();
      render();
    }));
    $$("[data-value]", view).forEach(input => input.addEventListener("change", () => {
      const entry = state.records[todayKey()].entries[input.dataset.value];
      entry.value = Math.max(0, Number(input.value) || 0);
      entry.status = entry.value >= entry.target ? "complete" : entry.value > 0 ? "pending" : entry.status === "complete" ? "pending" : entry.status;
      saveState();
      render();
    }));
    $$("[data-mood]", view).forEach(button => button.addEventListener("click", () => {
      state.records[todayKey()].mood = button.dataset.mood;
      saveState();
      render();
    }));
    $$("[data-quick-delete]", view).forEach(button => button.addEventListener("click", () => deleteHabit(button.dataset.quickDelete)));
    $("#dailyNote", view)?.addEventListener("input", debounce(event => {
      state.records[todayKey()].note = event.target.value;
      saveState();
    }, 250));
    $(".empty-state button", view)?.addEventListener("click", () => openHabitDialog());
  }

  function renderStats() {
    const records = sortedRecords();
    const todayScore = recordMetrics(state.records[todayKey()]).score;
    const avg7 = averageScore(lastNDates(7));
    const avg30 = averageScore(lastNDates(30));
    const monthDates = records.filter(record => record.date.startsWith(todayKey().slice(0,7))).map(record => record.date);
    const monthly = averageScore(monthDates);
    const totalComplete = records.reduce((sum, record) => sum + recordMetrics(record).completed, 0);
    const best = extremumDay(records, "best");
    const worst = extremumDay(records, "worst");
    const weekdays = weekdayPerformance(records);
    const thisWeek = averageScore(lastNDates(7));
    const previousWeek = averageScore(dateRange(13, 7));
    const difference = Math.round(thisWeek - previousWeek);
    const habits = state.habits.filter(habit => habit.status !== "archived");
    view.innerHTML = `
      <div class="stats-grid">
        ${metricHtml("Hoy", `${todayScore}%`)}
        ${metricHtml("Últimos 7 días", `${avg7}%`, difference)}
        ${metricHtml("Últimos 30 días", `${avg30}%`)}
        ${metricHtml("Promedio mensual", `${monthly}%`)}
        ${metricHtml("Completados", totalComplete)}
        ${metricHtml("Días registrados", records.length)}
        ${metricHtml("Mejor día", best ? `${best.score}%` : "—", null, best?.date ? shortDate(best.date) : "")}
        ${metricHtml("Peor día", worst ? `${worst.score}%` : "—", null, worst?.date ? shortDate(worst.date) : "")}
      </div>
      <article class="card chart-card">
        <div class="section-head"><div><h2>Resumen semanal</h2><p>Disciplina de los últimos siete días</p></div><span class="badge">${difference >= 0 ? "+" : ""}${difference}% vs. semana anterior</span></div>
        <div class="bar-chart">${lastNDates(7).map(date => `<div class="bar-col"><div class="bar" style="height:${Math.max(3, scoreForDate(date))}%"></div><small>${weekdayShort(date)}</small></div>`).join("")}</div>
      </article>
      <div class="section-head"><div><h2>Rendimiento por hábito</h2><p>Rachas y evolución individual</p></div></div>
      ${habits.length ? `<div class="habit-stat-grid">${habits.map(habitStatHtml).join("")}</div>` : emptyHtml("↗", "Todavía no hay estadísticas", "Creá hábitos y registrá tus días para descubrir patrones.")}
      <div class="section-head"><div><h2>Patrones</h2></div></div>
      <div class="stats-grid">
        ${metricHtml("Mejor día semanal", weekdays.best?.name || "—", null, weekdays.best ? `${weekdays.best.score}% promedio` : "")}
        ${metricHtml("Día más difícil", weekdays.worst?.name || "—", null, weekdays.worst ? `${weekdays.worst.score}% promedio` : "")}
        ${metricHtml("Mejor hábito", bestHabit()?.name || "—", null, bestHabit() ? `${bestHabit().score}%` : "")}
        ${metricHtml("Más incumplido", worstHabit()?.name || "—", null, worstHabit() ? `${worstHabit().failed} veces` : "")}
      </div>`;
  }

  function metricHtml(label, value, trend = null, caption = "") {
    return `<article class="card metric"><small>${label}</small><strong>${value}</strong>${trend !== null ? `<small class="${trend >= 0 ? "trend-up" : "trend-down"}">${trend >= 0 ? "↑" : "↓"} ${Math.abs(trend)}% vs. anterior</small>` : caption ? `<small>${caption}</small>` : ""}</article>`;
  }

  function habitStatHtml(habit) {
    const stat = habitStats(habit.id);
    return `<article class="card habit-stat" style="--habit-color:${habit.color}">
      <div class="habit-stat-head"><div><span class="habit-icon">${escapeHtml(habit.icon)}</span><span><strong>${escapeHtml(habit.name)}</strong><small class="muted">${escapeHtml(habit.category)}</small></span></div><strong>${stat.score}%</strong></div>
      <div class="progress-track"><div class="progress-fill" style="width:${stat.score}%"></div></div>
      <div class="stat-line">
        <span><strong>${stat.completed}</strong>Cumplidos</span><span><strong>${stat.failed}</strong>Incumplidos</span><span><strong>${stat.current}</strong>Racha</span><span><strong>${stat.best}</strong>Mejor</span>
      </div>
      <p class="muted">Semana ${stat.week}% · Mes ${stat.month}% · Última vez: ${stat.last ? shortDate(stat.last) : "—"}</p>
    </article>`;
  }

  function renderCalendar() {
    const year = calendarCursor.getFullYear();
    const month = calendarCursor.getMonth();
    const first = new Date(year, month, 1);
    const days = new Date(year, month + 1, 0).getDate();
    const offset = (first.getDay() + 6) % 7;
    const cells = Array(offset).fill(null).concat(Array.from({length: days}, (_, i) => dateKey(new Date(year, month, i + 1))));
    view.innerHTML = `<article class="card calendar-wrap">
      <div class="calendar-toolbar">
        <button class="icon-button" id="prevMonth" aria-label="Mes anterior">‹</button>
        <h2>${new Intl.DateTimeFormat("es-AR",{month:"long",year:"numeric"}).format(first)}</h2>
        <button class="icon-button" id="nextMonth" aria-label="Mes siguiente">›</button>
      </div>
      <div class="calendar-grid">
        ${["Lun","Mar","Mié","Jue","Vie","Sáb","Dom"].map(day => `<div class="calendar-label">${day}</div>`).join("")}
        ${cells.map(date => date ? calendarDayHtml(date) : '<div class="calendar-day empty"></div>').join("")}
      </div>
      <div class="legend"><span><i style="background:var(--panel-2)"></i>Sin registro</span><span><i style="background:#ef6461"></i>0–39%</span><span><i style="background:#f2b84b"></i>40–79%</span><span><i style="background:#37c98b"></i>80–100%</span></div>
    </article>`;
    $("#prevMonth").addEventListener("click", () => { calendarCursor = new Date(year, month - 1, 1); render(); });
    $("#nextMonth").addEventListener("click", () => { calendarCursor = new Date(year, month + 1, 1); render(); });
    $$("[data-calendar-date]", view).forEach(button => button.addEventListener("click", () => openDayDialog(button.dataset.calendarDate)));
  }

  function calendarDayHtml(date) {
    const record = state.records[date];
    const score = record ? recordMetrics(record).score : null;
    const scoreClass = score === null ? "" : score < 40 ? "score-red" : score < 80 ? "score-yellow" : "score-green";
    return `<button class="calendar-day ${scoreClass} ${date === todayKey() ? "today" : ""}" data-calendar-date="${date}">${Number(date.slice(8))}${score !== null ? `<small>${score}%</small>` : ""}</button>`;
  }

  function renderHistory() {
    const records = sortedRecords().filter(record => {
      if (historyFilter.date && record.date !== historyFilter.date) return false;
      if (historyFilter.category !== "Todas" && !Object.values(record.entries).some(entry => entry.category === historyFilter.category)) return false;
      return true;
    });
    view.innerHTML = `
      <div class="section-head">
        <div><h2>Días registrados</h2><p>${records.length} resultados</p></div>
        <div class="filters"><input id="historyDate" type="date" value="${historyFilter.date}"><select id="historyCategory">${categoryOptions(historyFilter.category, true)}</select></div>
      </div>
      ${records.length ? `<div class="history-list">${records.map(historyCardHtml).join("")}</div>` : emptyHtml("◷", "No encontramos registros", "Probá cambiando los filtros o empezá a registrar tus hábitos de hoy.")}
    `;
    $("#historyDate").addEventListener("change", event => { historyFilter.date = event.target.value; render(); });
    $("#historyCategory").addEventListener("change", event => { historyFilter.category = event.target.value; render(); });
    $$("[data-history-toggle]", view).forEach(button => button.addEventListener("click", () => {
      const detail = $(`#detail-${CSS.escape(button.dataset.historyToggle)}`);
      detail.hidden = !detail.hidden;
    }));
    $$("[data-history-edit]", view).forEach(button => button.addEventListener("click", () => openDayDialog(button.dataset.historyEdit, true)));
    $$("[data-history-delete]", view).forEach(button => button.addEventListener("click", () => confirmAction("Eliminar registro", "Este día se borrará del historial de forma permanente.", () => {
      delete state.records[button.dataset.historyDelete];
      saveState();
      render();
      showToast("Registro eliminado.");
    })));
  }

  function historyCardHtml(record) {
    const metrics = recordMetrics(record);
    const entries = Object.values(record.entries).filter(entry => historyFilter.category === "Todas" || entry.category === historyFilter.category);
    const group = status => entries.filter(entry => entry.status === status);
    return `<article class="card history-card">
      <button class="history-summary" data-history-toggle="${record.date}">
        <div class="history-score" style="--score:${metrics.score}"><span>${metrics.score}%</span></div>
        <div><strong>${formatLongDate(record.date)}</strong><p class="muted">${metrics.completed} de ${metrics.total} hábitos cumplidos ${record.mood ? `· ${record.mood}` : ""}</p></div>
        <span class="muted">Ver detalle ↓</span>
      </button>
      <div id="detail-${record.date}" class="history-detail" hidden>
        <div class="detail-groups">
          ${detailGroup("Cumplidos", group("complete"), "✓")}
          ${detailGroup("No cumplidos", group("failed").concat(group("pending")), "×")}
          ${detailGroup("Omitidos", group("skipped"), "—")}
        </div>
        ${record.note ? `<p class="muted">“${escapeHtml(record.note)}”</p>` : ""}
        <div class="modal-actions"><button class="ghost-button" data-history-edit="${record.date}">Editar</button><button class="danger-button" data-history-delete="${record.date}">Eliminar</button></div>
      </div>
    </article>`;
  }

  function detailGroup(title, entries, icon) {
    return `<div class="detail-group"><h4>${icon} ${title}</h4>${entries.length ? entries.map(entry => `<div class="detail-item">${escapeHtml(entry.name)} · ${escapeHtml(entry.category)}</div>`).join("") : '<div class="detail-item">Ninguno</div>'}</div>`;
  }

  function renderHabits() {
    const priority = { high: 0, medium: 1, low: 2 };
    const habits = state.habits.filter(habit => {
      if (habitFilter.status !== "all" && habit.status !== habitFilter.status) return false;
      if (habitFilter.category !== "Todas" && habit.category !== habitFilter.category) return false;
      if (habitFilter.folderId === "none" && habit.folderId) return false;
      if (!["all", "none"].includes(habitFilter.folderId) && habit.folderId !== habitFilter.folderId) return false;
      return habit.name.toLowerCase().includes(habitFilter.search.toLowerCase());
    }).sort((a,b) => habitFilter.sort === "name" ? a.name.localeCompare(b.name) : habitFilter.sort === "created" ? b.createdAt.localeCompare(a.createdAt) : priority[a.priority] - priority[b.priority]);
    view.innerHTML = `
      <div class="section-head">
        <div><h2>Todos tus hábitos</h2><p>${habits.length} resultados</p></div>
        <button class="primary-button" id="addHabit">＋ Agregar</button>
      </div>
      <div class="card filter-panel">
        <label class="filter-search">
          <span class="filter-search-icon">⌕</span>
          <input id="habitSearch" type="search" placeholder="Buscar por nombre..." value="${escapeHtml(habitFilter.search)}">
        </label>
        <div class="filter-grid">
          <label class="filter-control"><span>Categoría</span><select id="habitCategoryFilter">${categoryOptions(habitFilter.category, true)}</select></label>
          <label class="filter-control"><span>Espacio</span><select id="habitFolderFilter">${folderOptions(habitFilter.folderId, true)}</select></label>
          <label class="filter-control"><span>Estado</span><select id="habitStatusFilter"><option value="active">Activos</option><option value="paused">Pausados</option><option value="archived">Archivados</option><option value="all">Todos</option></select></label>
          <label class="filter-control"><span>Orden</span><select id="habitSort"><option value="priority">Prioridad</option><option value="name">Nombre A–Z</option><option value="created">Más recientes</option></select></label>
        </div>
        <div class="filter-footer">
          <span class="muted">${habits.length} ${habits.length === 1 ? "hábito encontrado" : "hábitos encontrados"}</span>
          <button class="filter-clear" id="clearHabitFilters" type="button">× Limpiar filtros</button>
        </div>
      </div>
      <div class="section-head"><div></div></div>
      ${habits.length ? `<div class="habit-list">${habits.map(manageHabitHtml).join("")}</div>` : emptyHtml("🎯", "No hay hábitos en esta vista", "Ajustá los filtros o creá uno nuevo.", "Crear hábito")}
    `;
    $("#habitStatusFilter").value = habitFilter.status;
    $("#habitSort").value = habitFilter.sort;
    $("#addHabit").addEventListener("click", () => openHabitDialog());
    $("#habitSearch").addEventListener("input", debounce(event => { habitFilter.search = event.target.value; render(); }, 180));
    $("#habitCategoryFilter").addEventListener("change", event => { habitFilter.category = event.target.value; render(); });
    $("#habitFolderFilter").addEventListener("change", event => { habitFilter.folderId = event.target.value; render(); });
    $("#habitStatusFilter").addEventListener("change", event => { habitFilter.status = event.target.value; render(); });
    $("#habitSort").addEventListener("change", event => { habitFilter.sort = event.target.value; render(); });
    $("#clearHabitFilters").addEventListener("click", () => {
      habitFilter = { search: "", category: "Todas", folderId: "all", status: "active", sort: "priority" };
      render();
    });
    $$("[data-edit-habit]", view).forEach(button => button.addEventListener("click", () => openHabitDialog(button.dataset.editHabit)));
    $$("[data-status-habit]", view).forEach(button => button.addEventListener("click", () => {
      const habit = state.habits.find(item => item.id === button.dataset.statusHabit);
      habit.status = button.dataset.nextStatus;
      habit.updatedAt = new Date().toISOString();
      saveState();
      render();
      showToast(habit.status === "active" ? "Hábito reactivado." : habit.status === "paused" ? "Hábito pausado." : "Hábito archivado.");
    }));
    $$("[data-delete-habit]", view).forEach(button => button.addEventListener("click", () => deleteHabit(button.dataset.deleteHabit)));
    $(".empty-state button", view)?.addEventListener("click", () => openHabitDialog());
  }

  function manageHabitHtml(habit) {
    const frequency = habit.frequency === "daily" ? "Todos los días" : habit.frequency === "specific" ? habit.days.map(dayName).join(", ") : `${habit.timesPerWeek} veces por semana`;
    const folder = state.folders.find(item => item.id === habit.folderId);
    return `<article class="card habit-manage-row" style="--habit-color:${habit.color}">
      <div class="habit-icon">${escapeHtml(habit.icon)}</div>
      <div><div class="habit-name">${escapeHtml(habit.name)} ${habit.priority === "high" ? '<span class="badge high">Prioritario</span>' : ""}</div><div class="habit-meta">${folder ? `${escapeHtml(folder.icon)} ${escapeHtml(folder.name)} · ` : ""}${escapeHtml(habit.category)} · ${frequency} · ${habit.type === "numeric" ? `${habit.target} ${escapeHtml(habit.unit)}` : "Sí o no"} · ${statusLabel(habit.status)}</div></div>
      <div class="menu-actions">
        <button class="ghost-button" data-edit-habit="${habit.id}">Editar</button>
        ${habit.status === "active" ? `<button class="ghost-button" data-status-habit="${habit.id}" data-next-status="paused">Pausar</button><button class="ghost-button" data-status-habit="${habit.id}" data-next-status="archived">Archivar</button>` : `<button class="ghost-button" data-status-habit="${habit.id}" data-next-status="active">Reactivar</button>`}
        <button class="danger-button" data-delete-habit="${habit.id}">Eliminar</button>
      </div>
    </article>`;
  }

  function renderSpaces() {
    const assigned = state.habits.filter(habit => habit.folderId).length;
    const unassigned = state.habits.length - assigned;
    view.innerHTML = `
      <div class="section-head">
        <div><h2>Tus espacios</h2><p>Agrupá hábitos por facultad, trabajo, salud o cualquier área de tu vida.</p></div>
        <button class="primary-button" id="addFolder">＋ Nuevo espacio</button>
      </div>
      <div class="stats-grid">
        ${metricHtml("Espacios", state.folders.length)}
        ${metricHtml("Hábitos organizados", assigned)}
        ${metricHtml("Sin espacio", unassigned)}
        ${metricHtml("Total de hábitos", state.habits.length)}
      </div>
      <div class="section-head"><div><h2>Carpetas</h2><p>Abrí una carpeta para ver sus hábitos.</p></div></div>
      ${state.folders.length ? `<div class="folder-grid">${state.folders.map(folderCardHtml).join("")}</div>` : emptyHtml("📁", "Creá tu primer espacio", "Por ejemplo: Facultad, Trabajo, Salud o Proyectos.", "Crear espacio")}
    `;
    bindSpaceEvents();
  }

  function folderCardHtml(folder) {
    const count = state.habits.filter(habit => habit.folderId === folder.id).length;
    return `<article class="folder-card card" style="--folder-color:${folder.color}">
      <button class="folder-card-main" data-open-folder="${folder.id}"><span class="folder-icon">${escapeHtml(folder.icon)}</span><span class="folder-copy"><strong>${escapeHtml(folder.name)}</strong><small>${count} ${count === 1 ? "hábito" : "hábitos"}</small></span><span aria-hidden="true">›</span></button>
      <div class="folder-actions"><button class="ghost-button" data-edit-folder="${folder.id}">Editar</button><button class="danger-button" data-delete-folder="${folder.id}">Eliminar</button></div>
    </article>`;
  }

  function bindSpaceEvents() {
    $("#addFolder").addEventListener("click", () => openFolderDialog());
    $(".empty-state button", view)?.addEventListener("click", () => openFolderDialog());
    $$("[data-open-folder]", view).forEach(button => button.addEventListener("click", () => {
      habitFilter.folderId = button.dataset.openFolder;
      navigate("habits");
    }));
    $$("[data-edit-folder]", view).forEach(button => button.addEventListener("click", () => openFolderDialog(button.dataset.editFolder)));
    $$("[data-delete-folder]", view).forEach(button => button.addEventListener("click", () => {
      const folder = state.folders.find(item => item.id === button.dataset.deleteFolder);
      const count = state.habits.filter(habit => habit.folderId === folder.id).length;
      confirmAction("Eliminar espacio", `${count ? `${count} ${count === 1 ? "hábito quedará" : "hábitos quedarán"} sin espacio. ` : ""}No se eliminará ningún hábito ni su historial.`, () => {
        state.habits.forEach(habit => { if (habit.folderId === folder.id) habit.folderId = null; });
        state.folders = state.folders.filter(item => item.id !== folder.id);
        if (habitFilter.folderId === folder.id) habitFilter.folderId = "all";
        saveState();
        populateFolders();
        render();
        showToast("Espacio eliminado. Los hábitos se conservaron.");
      });
    }));
  }

  function renderSettings() {
    const settings = state.settings;
    view.innerHTML = `<div class="settings-grid">
      <article class="card settings-card">
        <h3>Perfil y apariencia</h3><p>Personalizá cómo se siente tu espacio.</p>
        <label class="setting-row"><span>Tu nombre</span><input id="userName" maxlength="30" value="${escapeHtml(settings.userName)}" placeholder="Opcional"></label>
        <label class="setting-row"><span>Tema</span><select id="themeSetting"><option value="dark">Oscuro</option><option value="light">Claro</option></select></label>
        <label class="setting-row"><span>Mensajes motivacionales</span><span class="switch"><input id="motivationSetting" type="checkbox" ${settings.motivation ? "checked" : ""}><span></span></span></label>
      </article>
      <article class="card settings-card">
        <h3>Regla de racha</h3><p>Elegí cuándo un día cuenta como cumplido.</p>
        <label class="setting-row"><span>Criterio</span><select id="streakRule"><option value="all">Todos los hábitos</option><option value="eighty">Al menos 80%</option><option value="priority">Hábitos prioritarios</option></select></label>
        <label class="setting-row"><span>Notificaciones</span><span class="switch"><input id="notificationSetting" type="checkbox" ${settings.notifications ? "checked" : ""}><span></span></span></label>
      </article>
      <article class="card settings-card">
        <h3>Tus datos</h3><p>Todo vive únicamente en este navegador.</p>
        <div class="setting-row"><span>Exportar copia JSON</span><button class="ghost-button" id="exportData">Exportar</button></div>
        <div class="setting-row"><span>Restaurar copia JSON</span><button class="ghost-button" id="importData">Importar</button></div>
      </article>
      <article class="card settings-card danger-zone">
        <h3>Borrar todos los datos</h3><p>Elimina hábitos, historial y configuración de este dispositivo.</p>
        <div class="setting-row"><span>Acción irreversible</span><button class="danger-button" id="clearData">Borrar todo</button></div>
      </article>
    </div>`;
    $("#themeSetting").value = settings.theme;
    $("#streakRule").value = settings.streakRule;
    $("#userName").addEventListener("input", debounce(event => updateSetting("userName", event.target.value.trim()), 250));
    $("#themeSetting").addEventListener("change", event => { updateSetting("theme", event.target.value); applyTheme(); });
    $("#motivationSetting").addEventListener("change", event => updateSetting("motivation", event.target.checked));
    $("#streakRule").addEventListener("change", event => { updateSetting("streakRule", event.target.value); render(); });
    $("#notificationSetting").addEventListener("change", requestNotifications);
    $("#exportData").addEventListener("click", exportData);
    $("#importData").addEventListener("click", () => $("#importFile").click());
    $("#clearData").addEventListener("click", () => confirmAction("Borrar todos los datos", "Momentum volverá a su estado inicial. Antes podés exportar una copia.", () => {
      state = defaultState();
      localStorage.removeItem(STORAGE_KEY);
      ensureTodayRecord();
      applyTheme();
      navigate("today");
      showToast("Todos los datos fueron eliminados.");
    }));
  }

  function updateSetting(key, value) {
    state.settings[key] = value;
    saveState();
  }

  async function requestNotifications(event) {
    if (!event.target.checked) {
      updateSetting("notifications", false);
      return;
    }
    if (!("Notification" in window)) {
      event.target.checked = false;
      showToast("Este navegador no admite notificaciones.");
      return;
    }
    const permission = await Notification.requestPermission();
    const allowed = permission === "granted";
    event.target.checked = allowed;
    updateSetting("notifications", allowed);
    showToast(allowed ? "Notificaciones activadas." : "Permiso de notificaciones no concedido.");
  }

  function openHabitDialog(id = null) {
    habitForm.reset();
    habitForm.elements.id.value = "";
    habitForm.elements.color.value = "#8b5cf6";
    habitForm.elements.timesPerWeek.value = 3;
    habitForm.elements.target.value = 1;
    populateFolders();
    $("#habitDialogTitle").textContent = id ? "Editar hábito" : "Nuevo hábito";
    const habit = id ? state.habits.find(item => item.id === id) : null;
    if (habit) {
      Object.entries(habit).forEach(([key, value]) => {
        const control = habitForm.elements[key];
        if (control && key !== "days") control.value = value;
      });
      $$('input[name="days"]', habitForm).forEach(input => input.checked = habit.days.includes(Number(input.value)));
    }
    updateHabitFormVisibility();
    habitDialog.showModal();
    setTimeout(() => habitForm.elements.name.focus(), 50);
  }

  function openFolderDialog(id = null) {
    folderForm.reset();
    folderForm.elements.id.value = "";
    folderForm.elements.color.value = "#8b5cf6";
    $("#folderDialogTitle").textContent = id ? "Editar espacio" : "Nuevo espacio";
    const folder = id ? state.folders.find(item => item.id === id) : null;
    if (folder) Object.entries(folder).forEach(([key, value]) => { if (folderForm.elements[key]) folderForm.elements[key].value = value; });
    folderDialog.showModal();
    setTimeout(() => folderForm.elements.name.focus(), 50);
  }

  function saveFolderFromForm(event) {
    event.preventDefault();
    if (!folderForm.reportValidity()) return;
    const form = new FormData(folderForm);
    const name = form.get("name").trim();
    const id = form.get("id") || uid();
    const duplicate = state.folders.some(folder => folder.id !== id && folder.name.toLowerCase() === name.toLowerCase());
    if (duplicate) {
      showToast("Ya existe un espacio con ese nombre.");
      return;
    }
    const existing = state.folders.find(folder => folder.id === id);
    const folder = normalizeFolder({ id, name, icon: form.get("icon"), color: form.get("color"), createdAt: existing?.createdAt || new Date().toISOString() });
    if (existing) Object.assign(existing, folder);
    else state.folders.push(folder);
    saveState();
    populateFolders();
    folderDialog.close();
    render();
    showToast(existing ? "Espacio actualizado." : "Espacio creado.");
  }

  function updateHabitFormVisibility() {
    const frequency = habitForm.elements.frequency.value;
    const type = habitForm.elements.type.value;
    $("#specificDays").hidden = frequency !== "specific";
    $("#weeklyTarget").hidden = frequency !== "weekly";
    $("#numericFields").hidden = type !== "numeric";
  }

  function saveHabitFromForm(event) {
    event.preventDefault();
    if (!habitForm.reportValidity()) return;
    const form = new FormData(habitForm);
    const frequency = form.get("frequency");
    const days = form.getAll("days").map(Number);
    if (frequency === "specific" && !days.length) {
      showToast("Elegí al menos un día de la semana.");
      return;
    }
    const id = form.get("id") || uid();
    const existing = state.habits.find(habit => habit.id === id);
    const habit = normalizeHabit({
      ...(existing || {}),
      id,
      name: form.get("name").trim(),
      category: form.get("category"),
      folderId: form.get("folderId") || null,
      icon: form.get("icon"),
      color: form.get("color"),
      priority: form.get("priority"),
      frequency,
      days,
      timesPerWeek: Number(form.get("timesPerWeek")),
      type: form.get("type"),
      target: Number(form.get("target")),
      unit: form.get("unit").trim(),
      status: existing?.status || "active",
      createdAt: existing?.createdAt || todayKey(),
      updatedAt: new Date().toISOString()
    });
    if (existing) Object.assign(existing, habit);
    else state.habits.push(habit);
    ensureTodayRecord();
    if (state.records[todayKey()].entries[id]) Object.assign(state.records[todayKey()].entries[id], snapshotEntry(habit), { value: state.records[todayKey()].entries[id].value, status: state.records[todayKey()].entries[id].status });
    saveState();
    habitDialog.close();
    render();
    showToast(existing ? "Hábito actualizado." : "Hábito creado.");
  }

  function openDayDialog(date, editing = false) {
    const record = state.records[date];
    if (!record) {
      showToast("Ese día todavía no tiene registro.");
      return;
    }
    const entries = Object.values(record.entries);
    const metrics = recordMetrics(record);
    $("#dayDialogContent").innerHTML = `
      <div class="modal-head"><div><p class="eyebrow">${editing ? "Editar registro" : `${metrics.score}% de cumplimiento`}</p><h2>${formatLongDate(date)}</h2></div><button class="icon-button" data-day-close>×</button></div>
      <div class="habit-list">${entries.length ? entries.map(entry => `<article class="habit-row"><div class="habit-icon">${entry.status === "complete" ? "✓" : entry.status === "skipped" ? "—" : "×"}</div><div><strong>${escapeHtml(entry.name)}</strong><div class="habit-meta">${escapeHtml(entry.category)}${entry.type === "numeric" ? ` · ${entry.value}/${entry.target} ${escapeHtml(entry.unit)}` : ""}</div></div>${editing ? `<div class="habit-actions"><button class="state-button complete ${entry.status === "complete" ? "active" : ""}" data-day-state="complete" data-id="${entry.habitId}">✓</button><button class="state-button failed ${entry.status === "failed" ? "active" : ""}" data-day-state="failed" data-id="${entry.habitId}">×</button><button class="state-button skipped ${entry.status === "skipped" ? "active" : ""}" data-day-state="skipped" data-id="${entry.habitId}">—</button></div>` : ""}</article>`).join("") : '<p class="muted">Sin hábitos registrados.</p>'}</div>
      ${editing ? `<label class="field conditional-field"><span>Nota</span><textarea id="editDayNote">${escapeHtml(record.note)}</textarea></label><div class="modal-actions"><button class="primary-button" id="saveDayEdit">Guardar cambios</button></div>` : record.note ? `<p class="muted">“${escapeHtml(record.note)}”</p>` : ""}
    `;
    $("[data-day-close]", dayDialog).addEventListener("click", () => dayDialog.close());
    if (editing) {
      $$("[data-day-state]", dayDialog).forEach(button => button.addEventListener("click", () => {
        record.entries[button.dataset.id].status = button.dataset.dayState;
        $$(`[data-id="${button.dataset.id}"]`, dayDialog).forEach(item => item.classList.remove("active"));
        button.classList.add("active");
      }));
      $("#saveDayEdit", dayDialog).addEventListener("click", () => {
        record.note = $("#editDayNote", dayDialog).value;
        record.finalized = date !== todayKey();
        saveState();
        dayDialog.close();
        render();
        showToast("Registro actualizado.");
      });
    }
    dayDialog.showModal();
  }

  function recordMetrics(record) {
    const entries = Object.values(record?.entries || {});
    const applicable = entries.filter(entry => entry.status !== "skipped");
    const completed = applicable.filter(entry => entry.status === "complete").length;
    return {
      completed,
      failed: applicable.filter(entry => entry.status === "failed").length,
      pending: applicable.filter(entry => entry.status === "pending").length,
      skipped: entries.filter(entry => entry.status === "skipped").length,
      total: applicable.length,
      score: applicable.length ? Math.round(completed / applicable.length * 100) : 0
    };
  }

  function dayMeetsStreak(record) {
    const entries = Object.values(record?.entries || {}).filter(entry => entry.status !== "skipped");
    if (!entries.length) return false;
    if (state.settings.streakRule === "all") return entries.every(entry => entry.status === "complete");
    if (state.settings.streakRule === "priority") {
      const priority = entries.filter(entry => entry.priority === "high");
      return priority.length ? priority.every(entry => entry.status === "complete") : recordMetrics(record).score >= 80;
    }
    return recordMetrics(record).score >= 80;
  }

  function generalStreaks() {
    const dates = sortedRecords().map(record => record.date);
    if (!dates.length) return { current: 0, best: 0 };
    const allDates = dateSpan(dates[dates.length - 1], todayKey());
    let current = 0, best = 0, run = 0;
    allDates.forEach(date => {
      if (dayMeetsStreak(state.records[date])) { run += 1; best = Math.max(best, run); } else run = 0;
    });
    for (let index = allDates.length - 1; index >= 0; index--) {
      if (dayMeetsStreak(state.records[allDates[index]])) current += 1;
      else if (allDates[index] === todayKey() && !state.records[allDates[index]]?.finalized) continue;
      else break;
    }
    return { current, best };
  }

  function habitStats(id) {
    const rows = sortedRecords().map(record => ({ date: record.date, entry: record.entries[id] })).filter(row => row.entry && row.entry.status !== "skipped");
    const completed = rows.filter(row => row.entry.status === "complete");
    const failed = rows.filter(row => row.entry.status === "failed");
    let run = 0, best = 0;
    rows.forEach(row => { if (row.entry.status === "complete") { run++; best = Math.max(best, run); } else run = 0; });
    let current = 0;
    for (let index = rows.length - 1; index >= 0 && rows[index].entry.status === "complete"; index--) current++;
    const score = rows.length ? Math.round(completed.length / rows.length * 100) : 0;
    const scoreWithin = dates => {
      const selected = rows.filter(row => dates.includes(row.date));
      return selected.length ? Math.round(selected.filter(row => row.entry.status === "complete").length / selected.length * 100) : 0;
    };
    return { completed: completed.length, failed: failed.length, score, current, best, week: scoreWithin(lastNDates(7)), month: scoreWithin(lastNDates(30)), last: completed.at(-1)?.date || null };
  }

  function bestHabit() {
    return state.habits.map(habit => ({ name: habit.name, score: habitStats(habit.id).score })).filter(item => item.score > 0).sort((a,b) => b.score-a.score)[0] || null;
  }

  function worstHabit() {
    return state.habits.map(habit => ({ name: habit.name, failed: habitStats(habit.id).failed })).filter(item => item.failed > 0).sort((a,b) => b.failed-a.failed)[0] || null;
  }

  function weekdayPerformance(records) {
    const groups = Array.from({length:7}, (_, day) => ({ day, scores: [] }));
    records.forEach(record => groups[parseDate(record.date).getDay()].scores.push(recordMetrics(record).score));
    const values = groups.filter(group => group.scores.length).map(group => ({ name: dayName(group.day, false), score: Math.round(group.scores.reduce((a,b)=>a+b,0)/group.scores.length) }));
    return { best: [...values].sort((a,b)=>b.score-a.score)[0], worst: [...values].sort((a,b)=>a.score-b.score)[0] };
  }

  function extremumDay(records, mode) {
    if (!records.length) return null;
    return records.map(record => ({ date: record.date, score: recordMetrics(record).score })).sort((a,b) => mode === "best" ? b.score-a.score : a.score-b.score)[0];
  }

  function averageScore(dates) {
    const scores = dates.filter(date => state.records[date]).map(scoreForDate);
    return scores.length ? Math.round(scores.reduce((a,b)=>a+b,0)/scores.length) : 0;
  }

  function scoreForDate(date) { return recordMetrics(state.records[date]).score; }
  function sortedRecords() { return Object.values(state.records).sort((a,b) => a.date.localeCompare(b.date)); }
  function lastNDates(count) { return Array.from({length:count}, (_, index) => offsetDate(todayKey(), index - count + 1)); }
  function dateRange(fromAgo, toAgo) { return Array.from({length:fromAgo-toAgo+1}, (_, index) => offsetDate(todayKey(), -(fromAgo-index))); }
  function dateSpan(from, to) { const dates=[]; for(let cursor=parseDate(from); cursor<=parseDate(to); cursor.setDate(cursor.getDate()+1)) dates.push(dateKey(cursor)); return dates; }

  function exportData() {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `momentum-backup-${todayKey()}.json`;
    link.click();
    URL.revokeObjectURL(url);
    showToast("Copia exportada.");
  }

  async function importData(event) {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) return;
    try {
      if (file.size > 5_000_000) throw new Error("Archivo demasiado grande");
      const imported = migrateAndValidate(JSON.parse(await file.text()));
      confirmAction("Importar copia", "Los datos actuales serán reemplazados por el contenido del archivo.", () => {
        state = imported;
        reconcileDate();
        saveState();
        applyTheme();
        render();
        showToast("Datos importados correctamente.");
      }, "Importar");
    } catch (error) {
      console.warn(error);
      showToast("El archivo no es una copia válida de Momentum.");
    }
  }

  function confirmAction(title, message, callback, actionLabel = "Eliminar") {
    $("#confirmTitle").textContent = title;
    $("#confirmMessage").textContent = message;
    $("#confirmAccept").textContent = actionLabel;
    confirmCallback = callback;
    confirmDialog.showModal();
  }

  function toggleTheme() {
    state.settings.theme = state.settings.theme === "dark" ? "light" : "dark";
    saveState();
    applyTheme();
  }

  function applyTheme() {
    document.documentElement.dataset.theme = state.settings.theme;
    $("#themeToggle").textContent = state.settings.theme === "dark" ? "☼" : "☾";
  }

  function populateCategories() {
    $("#habitCategory").innerHTML = categoryOptions("General");
    populateFolders();
  }

  function populateFolders() {
    const select = $("#habitFolder");
    if (!select) return;
    const selected = select.value;
    select.innerHTML = folderOptions(selected);
  }

  function categoryOptions(selected, includeAll = false) {
    return `${includeAll ? `<option ${selected === "Todas" ? "selected" : ""}>Todas</option>` : ""}${CATEGORIES.map(category => `<option ${category === selected ? "selected" : ""}>${category}</option>`).join("")}`;
  }

  function folderOptions(selected, includeAll = false) {
    return `${includeAll ? `<option value="all" ${selected === "all" ? "selected" : ""}>Todos los espacios</option><option value="none" ${selected === "none" ? "selected" : ""}>Sin espacio</option>` : '<option value="">Sin espacio</option>'}${state.folders.map(folder => `<option value="${folder.id}" ${folder.id === selected ? "selected" : ""}>${escapeHtml(folder.icon)} ${escapeHtml(folder.name)}</option>`).join("")}`;
  }

  function deleteHabit(id) {
    const habit = state.habits.find(item => item.id === id);
    if (!habit) return;
    confirmAction("Eliminar hábito", `¿Querés eliminar “${habit.name}”? Sus registros anteriores seguirán visibles en el historial.`, () => {
      state.habits = state.habits.filter(item => item.id !== id);
      delete state.records[todayKey()]?.entries[id];
      saveState();
      render();
      showToast("Hábito eliminado.");
    });
  }

  function motivation(score, count) {
    if (!state.settings.motivation) return `${recordMetrics(state.records[todayKey()]).completed} de ${count} hábitos completados.`;
    if (!count) return "Las grandes transformaciones empiezan con una acción pequeña.";
    if (score === 100) return "Día perfecto. Disfrutá el impulso que construiste.";
    if (score >= 80) return "Excelente ritmo. Estás muy cerca de completar el día.";
    if (score >= 40) return "El progreso ya está en marcha. Seguí sumando.";
    return "No necesitás motivación perfecta, solo el próximo paso.";
  }

  function emptyHtml(icon, title, text, action = "") {
    return `<div class="empty-state"><div class="empty-icon">${icon}</div><h3>${title}</h3><p>${text}</p>${action ? `<button class="primary-button">${action}</button>` : ""}</div>`;
  }

  function showToast(message) {
    const toast = $("#toast");
    toast.textContent = message;
    toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("show"), 2600);
  }

  function getGreeting() {
    const hour = new Date().getHours();
    return hour < 12 ? "Buenos días" : hour < 20 ? "Buenas tardes" : "Buenas noches";
  }

  function formatLongDate(date) { return new Intl.DateTimeFormat("es-AR", { weekday:"long", day:"numeric", month:"long", year:"numeric" }).format(parseDate(date)); }
  function shortDate(date) { return new Intl.DateTimeFormat("es-AR", { day:"numeric", month:"short" }).format(parseDate(date)); }
  function weekdayShort(date) { return new Intl.DateTimeFormat("es-AR", { weekday:"short" }).format(parseDate(date)).slice(0,3); }
  function dayName(day, short = true) { const names = short ? ["Dom","Lun","Mar","Mié","Jue","Vie","Sáb"] : ["Domingo","Lunes","Martes","Miércoles","Jueves","Viernes","Sábado"]; return names[day]; }
  function todayKey() { return dateKey(new Date()); }
  function dateKey(date) { const local = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12); return `${local.getFullYear()}-${String(local.getMonth()+1).padStart(2,"0")}-${String(local.getDate()).padStart(2,"0")}`; }
  function parseDate(key) { const [year,month,day] = key.split("-").map(Number); return new Date(year, month-1, day, 12); }
  function offsetDate(key, days) { const date=parseDate(key); date.setDate(date.getDate()+days); return dateKey(date); }
  function startOfMonth(date) { return new Date(date.getFullYear(), date.getMonth(), 1); }
  function isDateKey(value) { return /^\d{4}-\d{2}-\d{2}$/.test(String(value)); }
  function clamp(value, min, max) { return Math.min(max, Math.max(min, value)); }
  function statusLabel(status) { return status === "active" ? "Activo" : status === "paused" ? "Pausado" : "Archivado"; }
  function uid() { return crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`; }
  function escapeHtml(value) { return String(value ?? "").replace(/[&<>"']/g, char => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#039;" })[char]); }
  function debounce(fn, wait) { let timer; return (...args) => { clearTimeout(timer); timer = setTimeout(() => fn(...args), wait); }; }
})();
