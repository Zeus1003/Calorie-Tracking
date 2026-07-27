const DB_NAME = "calorieTrackerMU";
const DB_VERSION = 2;
const STORES = { meals: "meals", entries: "entries", settings: "settings", progress: "progress" };

let db;
let deferredInstallPrompt = null;
let meals = [];
let entries = [];
let progressRecords = [];
let selectedDate = todayString();
let settings = { calorieTarget: 2000, theme: "light" };

const $ = (id) => document.getElementById(id);

document.addEventListener("DOMContentLoaded", init);

async function init() {
  db = await openDB();
  await seedMeals();
  await loadAllData();
  bindEvents();
  $("logDate").value = selectedDate;
  applyTheme();
  renderAll();
  registerServiceWorker();
}

function openDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORES.meals)) {
        database.createObjectStore(STORES.meals, { keyPath: "id" });
      }
      if (!database.objectStoreNames.contains(STORES.entries)) {
        const store = database.createObjectStore(STORES.entries, { keyPath: "id" });
        store.createIndex("date", "date", { unique: false });
      }
      if (!database.objectStoreNames.contains(STORES.settings)) {
        database.createObjectStore(STORES.settings, { keyPath: "key" });
      }
      if (!database.objectStoreNames.contains(STORES.progress)) {
        database.createObjectStore(STORES.progress, { keyPath: "date" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function tx(store, mode = "readonly") {
  return db.transaction(store, mode).objectStore(store);
}

function getAll(store) {
  return new Promise((resolve, reject) => {
    const req = tx(store).getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function put(store, value) {
  return new Promise((resolve, reject) => {
    const req = tx(store, "readwrite").put(value);
    req.onsuccess = () => resolve(value);
    req.onerror = () => reject(req.error);
  });
}

function remove(store, key) {
  return new Promise((resolve, reject) => {
    const req = tx(store, "readwrite").delete(key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

async function seedMeals() {
  const existing = await getAll(STORES.meals);
  if (existing.length) return;
  const starterMeals = [
    { id: crypto.randomUUID(), name: "Dholl puri with curry", servingQty: 1, servingUnit: "plate", calories: 650, protein: 18, category: "Mauritian", description: "Starter estimate. Adjust based on quantity, oil and accompaniments." },
    { id: crypto.randomUUID(), name: "Chicken curry with rice", servingQty: 1, servingUnit: "plate", calories: 700, protein: 35, category: "Mauritian", description: "Starter estimate for one standard plate." },
    { id: crypto.randomUUID(), name: "Mine frite", servingQty: 1, servingUnit: "plate", calories: 750, protein: 25, category: "Mauritian", description: "Starter estimate; restaurant portions may vary." },
    { id: crypto.randomUUID(), name: "Briani chicken", servingQty: 1, servingUnit: "plate", calories: 850, protein: 35, category: "Mauritian", description: "Starter estimate for a medium plate." },
    { id: crypto.randomUUID(), name: "Farata with curry", servingQty: 1, servingUnit: "plate", calories: 700, protein: 20, category: "Mauritian", description: "Starter estimate. Update to match your usual serving." }
  ];
  for (const meal of starterMeals) await put(STORES.meals, meal);
}

async function loadAllData() {
  meals = await getAll(STORES.meals);
  entries = await getAll(STORES.entries);
  progressRecords = await getAll(STORES.progress);
  const storedSettings = await getAll(STORES.settings);
  const settingsMap = Object.fromEntries(storedSettings.map(x => [x.key, x.value]));
  settings = { ...settings, ...settingsMap };
}

function bindEvents() {
  $("entryForm").addEventListener("submit", addEntry);
  $("progressForm").addEventListener("submit", saveProgress);
  $("savedMealSelect").addEventListener("change", populateFromSavedMeal);
  $("logDate").addEventListener("change", e => { selectedDate = e.target.value; renderAll(); });
  $("prevDay").addEventListener("click", () => shiftDate(-1));
  $("nextDay").addEventListener("click", () => shiftDate(1));
  $("openMealModal").addEventListener("click", () => openMealEditor());
  $("closeMealModal").addEventListener("click", () => $("mealModal").close());
  $("cancelMealBtn").addEventListener("click", () => $("mealModal").close());
  $("mealForm").addEventListener("submit", saveMeal);
  $("mealSearch").addEventListener("input", renderMealDatabase);
  $("clearDayBtn").addEventListener("click", clearSelectedDay);
  $("editGoalBtn").addEventListener("click", openGoalEditor);
  $("closeGoalModal").addEventListener("click", () => $("goalModal").close());
  $("cancelGoalBtn").addEventListener("click", () => $("goalModal").close());
  $("goalForm").addEventListener("submit", saveGoal);
  $("themeToggle").addEventListener("click", toggleTheme);
  $("exportBtn").addEventListener("click", exportBackup);
  $("importInput").addEventListener("change", importBackup);
  $("installBtn").addEventListener("click", installApp);

  window.addEventListener("beforeinstallprompt", e => {
    e.preventDefault();
    deferredInstallPrompt = e;
    $("installBtn").hidden = false;
  });
}

function renderAll() {
  renderSavedMealSelect();
  renderDailyEntries();
  renderSummary();
  renderMealDatabase();
  renderHistory();
  renderProgress();
}


async function saveProgress(e) {
  e.preventDefault();
  const existing = progressRecords.find(r => r.date === selectedDate) || {};
  const record = {
    date: selectedDate,
    weight: $("weightInput").value ? Number($("weightInput").value) : (existing.weight ?? null),
    workedOut: $("workedOutInput").value === "yes",
    workoutType: $("workoutTypeInput").value,
    workoutDuration: Number($("workoutDurationInput").value || 0),
    notes: $("progressNotesInput").value.trim(),
    updatedAt: new Date().toISOString()
  };
  await put(STORES.progress, record);
  const idx = progressRecords.findIndex(r => r.date === selectedDate);
  if (idx >= 0) progressRecords[idx] = record; else progressRecords.push(record);
  renderProgress();
  showToast("Daily progress saved");
}

function renderProgress() {
  const current = progressRecords.find(r => r.date === selectedDate);
  $("weightInput").value = current?.weight ?? "";
  $("workedOutInput").value = current?.workedOut ? "yes" : "no";
  $("workoutTypeInput").value = current?.workoutType || "";
  $("workoutDurationInput").value = current?.workoutDuration || "";
  $("progressNotesInput").value = current?.notes || "";

  const weighted = progressRecords
    .filter(r => Number.isFinite(Number(r.weight)) && r.weight !== null)
    .sort((a,b) => a.date.localeCompare(b.date));

  const latest = weighted.length ? weighted[weighted.length - 1] : null;
  const first = weighted.length ? weighted[0] : null;
  $("currentWeight").textContent = latest ? Number(latest.weight).toFixed(1) : "—";

  if (latest && first && latest.date !== first.date) {
    const change = Number(latest.weight) - Number(first.weight);
    $("weightChange").textContent = `${change > 0 ? "+" : ""}${change.toFixed(1)}`;
    $("weightChange").style.color = change < 0 ? "var(--success)" : change > 0 ? "var(--danger)" : "";
  } else {
    $("weightChange").textContent = "—";
    $("weightChange").style.color = "";
  }

  $("workoutStatus").textContent = current?.workedOut ? "Yes" : "No";
  $("workoutStatus").style.color = current?.workedOut ? "var(--success)" : "";

  const streak = calculateWorkoutStreak();
  $("workoutStreak").textContent = streak;

  renderProgressHistory();
  drawWeightChart(weighted.slice(-20));
}

function calculateWorkoutStreak() {
  const map = new Map(progressRecords.map(r => [r.date, r]));
  let streak = 0;
  const cursor = new Date(selectedDate + "T12:00:00");
  while (true) {
    const key = toDateInput(cursor);
    const record = map.get(key);
    if (!record?.workedOut) break;
    streak++;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

function renderProgressHistory() {
  const recent = [...progressRecords].sort((a,b) => b.date.localeCompare(a.date)).slice(0, 14);
  $("progressHistoryList").innerHTML = recent.length ? recent.map(r => `<div class="history-item">
    <div>
      <strong>${formatDate(r.date)}</strong>
      <div class="meta">${r.weight ? `${Number(r.weight).toFixed(1)} kg` : "No weight"}${r.workoutType ? ` · ${escapeHTML(r.workoutType)}` : ""}${r.workoutDuration ? ` · ${r.workoutDuration} min` : ""}${r.notes ? ` · ${escapeHTML(r.notes)}` : ""}</div>
    </div>
    <span class="progress-badge ${r.workedOut ? "yes" : "no"}">${r.workedOut ? "Workout done" : "Rest day"}</span>
    <button class="mini-btn" onclick="jumpToDate('${r.date}')">View</button>
  </div>`).join("") : '<div class="empty-state">Weight and workout history will appear here.</div>';
}

function drawWeightChart(records) {
  const canvas = $("weightChart");
  const ctx = canvas.getContext("2d");
  const rect = canvas.getBoundingClientRect();
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.max(600, rect.width * ratio);
  canvas.height = Math.max(220, rect.height * ratio);
  ctx.scale(ratio, ratio);
  const w = canvas.width / ratio;
  const h = canvas.height / ratio;
  ctx.clearRect(0, 0, w, h);

  const styles = getComputedStyle(document.documentElement);
  const text = styles.getPropertyValue("--muted").trim();
  const border = styles.getPropertyValue("--border").trim();
  const accent = styles.getPropertyValue("--text").trim();

  ctx.font = "12px -apple-system, BlinkMacSystemFont, sans-serif";
  ctx.fillStyle = text;

  if (records.length < 2) {
    ctx.textAlign = "center";
    ctx.fillText("Add at least two weight entries to see your trend.", w / 2, h / 2);
    return;
  }

  const pad = { left: 46, right: 20, top: 22, bottom: 38 };
  const values = records.map(r => Number(r.weight));
  let min = Math.min(...values);
  let max = Math.max(...values);
  if (min === max) { min -= 1; max += 1; }
  const range = max - min;
  min -= range * 0.12;
  max += range * 0.12;

  ctx.strokeStyle = border;
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const y = pad.top + ((h - pad.top - pad.bottom) * i / 4);
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(w - pad.right, y);
    ctx.stroke();
    const value = max - ((max - min) * i / 4);
    ctx.fillStyle = text;
    ctx.textAlign = "right";
    ctx.fillText(value.toFixed(1), pad.left - 8, y + 4);
  }

  const points = records.map((r, i) => ({
    x: pad.left + ((w - pad.left - pad.right) * i / (records.length - 1)),
    y: pad.top + ((max - Number(r.weight)) / (max - min)) * (h - pad.top - pad.bottom),
    record: r
  }));

  ctx.strokeStyle = accent;
  ctx.lineWidth = 3;
  ctx.beginPath();
  points.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
  ctx.stroke();

  points.forEach((p, i) => {
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
    ctx.fill();
    if (i === 0 || i === points.length - 1 || records.length <= 8) {
      ctx.fillStyle = text;
      ctx.textAlign = "center";
      ctx.fillText(p.record.date.slice(5), p.x, h - 14);
    }
  });
}

window.addEventListener("resize", () => {
  const weighted = progressRecords
    .filter(r => Number.isFinite(Number(r.weight)) && r.weight !== null)
    .sort((a,b) => a.date.localeCompare(b.date));
  drawWeightChart(weighted.slice(-20));
});

function renderSavedMealSelect() {
  const select = $("savedMealSelect");
  const current = select.value;
  const sorted = [...meals].sort((a,b) => a.name.localeCompare(b.name));
  select.innerHTML = '<option value="">Choose from your meal database</option>' +
    sorted.map(m => `<option value="${m.id}">${escapeHTML(m.name)} · ${m.calories} kcal</option>`).join("");
  if (sorted.some(m => m.id === current)) select.value = current;
}

function populateFromSavedMeal() {
  const meal = meals.find(m => m.id === $("savedMealSelect").value);
  if (!meal) return;
  $("entryName").value = meal.name;
  $("entryQty").value = meal.servingQty || 1;
  $("entryUnit").value = meal.servingUnit || "serving";
  $("entryCalories").value = meal.calories;
  $("entryProtein").value = meal.protein || "";
  $("entryNotes").value = meal.description || "";
}

async function addEntry(e) {
  e.preventDefault();
  const entry = {
    id: crypto.randomUUID(),
    date: selectedDate,
    period: $("mealPeriod").value,
    mealId: $("savedMealSelect").value || null,
    name: $("entryName").value.trim(),
    quantity: Number($("entryQty").value),
    unit: $("entryUnit").value,
    calories: Number($("entryCalories").value),
    protein: Number($("entryProtein").value || 0),
    notes: $("entryNotes").value.trim(),
    createdAt: new Date().toISOString()
  };
  await put(STORES.entries, entry);
  entries.push(entry);
  e.target.reset();
  $("entryQty").value = 1;
  renderAll();
  showToast("Meal added");
}

function renderDailyEntries() {
  const periods = ["Breakfast", "Lunch", "Dinner", "Snack"];
  const dayEntries = entries.filter(e => e.date === selectedDate);
  $("entryCount").textContent = dayEntries.length ? `${dayEntries.length} ${dayEntries.length === 1 ? "entry" : "entries"} logged.` : "No entries yet.";
  if (!dayEntries.length) {
    $("mealSections").innerHTML = '<div class="empty-state">Add your first meal for this day.</div>';
    return;
  }

  $("mealSections").innerHTML = periods.map(period => {
    const list = dayEntries.filter(e => e.period === period);
    if (!list.length) return "";
    const total = list.reduce((sum, e) => sum + e.calories, 0);
    return `<div class="meal-group">
      <h3>${period} · ${Math.round(total)} kcal</h3>
      ${list.map(entry => `<div class="entry-item">
        <div>
          <h4>${escapeHTML(entry.name)}</h4>
          <div class="meta">${entry.quantity} ${escapeHTML(entry.unit)}${entry.protein ? ` · ${entry.protein} g protein` : ""}${entry.notes ? ` · ${escapeHTML(entry.notes)}` : ""}</div>
        </div>
        <div class="calorie-pill">${Math.round(entry.calories)} kcal</div>
        <div class="row-actions">
          <button class="mini-btn" onclick="duplicateEntry('${entry.id}')">Copy</button>
          <button class="mini-btn" onclick="deleteEntry('${entry.id}')">Delete</button>
        </div>
      </div>`).join("")}
    </div>`;
  }).join("");
}

function renderSummary() {
  const dayEntries = entries.filter(e => e.date === selectedDate);
  const calories = dayEntries.reduce((sum, e) => sum + Number(e.calories || 0), 0);
  const protein = dayEntries.reduce((sum, e) => sum + Number(e.protein || 0), 0);
  const target = Number(settings.calorieTarget || 2000);
  const remaining = target - calories;
  const percent = target > 0 ? Math.round((calories / target) * 100) : 0;

  $("totalCalories").textContent = Math.round(calories).toLocaleString();
  $("targetCalories").textContent = target.toLocaleString();
  $("remainingCalories").textContent = Math.round(remaining).toLocaleString();
  $("remainingCalories").style.color = remaining < 0 ? "var(--danger)" : "";
  $("totalProtein").textContent = Math.round(protein).toLocaleString();
  $("progressLabel").textContent = `${percent}% of target`;
  $("progressFill").style.width = `${Math.min(percent, 100)}%`;
  $("progressFill").style.background = percent > 100 ? "var(--danger)" : "var(--accent)";
}

function renderMealDatabase() {
  const query = $("mealSearch").value.trim().toLowerCase();
  const list = meals
    .filter(m => [m.name, m.category, m.description].join(" ").toLowerCase().includes(query))
    .sort((a,b) => a.name.localeCompare(b.name));

  $("mealDatabaseList").innerHTML = list.length ? list.map(m => `<div class="database-item">
    <div>
      <h4>${escapeHTML(m.name)}</h4>
      <div class="meta">${m.servingQty} ${escapeHTML(m.servingUnit)} · ${m.calories} kcal · ${m.protein || 0} g protein · ${escapeHTML(m.category)}</div>
      ${m.description ? `<div class="meta">${escapeHTML(m.description)}</div>` : ""}
    </div>
    <div class="row-actions">
      <button class="mini-btn" onclick="quickAddMeal('${m.id}')">Log</button>
      <button class="mini-btn" onclick="openMealEditor('${m.id}')">Edit</button>
      <button class="mini-btn" onclick="deleteMeal('${m.id}')">Delete</button>
    </div>
  </div>`).join("") : '<div class="empty-state">No matching saved meals.</div>';
}

function renderHistory() {
  const grouped = {};
  for (const entry of entries) {
    if (!grouped[entry.date]) grouped[entry.date] = { calories: 0, protein: 0, count: 0 };
    grouped[entry.date].calories += Number(entry.calories || 0);
    grouped[entry.date].protein += Number(entry.protein || 0);
    grouped[entry.date].count += 1;
  }
  const days = Object.entries(grouped).sort((a,b) => b[0].localeCompare(a[0])).slice(0, 14);
  $("historyList").innerHTML = days.length ? days.map(([date, stats]) => `<div class="history-item">
    <div>
      <strong>${formatDate(date)}</strong>
      <div class="meta">${stats.count} entries · ${Math.round(stats.protein)} g protein</div>
    </div>
    <strong>${Math.round(stats.calories)} kcal</strong>
    <button class="mini-btn" onclick="jumpToDate('${date}')">View</button>
  </div>`).join("") : '<div class="empty-state">Your daily history will appear here.</div>';
}

function openMealEditor(id = "") {
  const meal = meals.find(m => m.id === id);
  $("mealForm").reset();
  $("mealId").value = meal?.id || "";
  $("mealModalTitle").textContent = meal ? "Edit meal" : "Create a meal";
  $("mealName").value = meal?.name || "";
  $("mealServingQty").value = meal?.servingQty || 1;
  $("mealServingUnit").value = meal?.servingUnit || "serving";
  $("mealCalories").value = meal?.calories ?? "";
  $("mealProtein").value = meal?.protein ?? "";
  $("mealCategory").value = meal?.category || "Mauritian";
  $("mealDescription").value = meal?.description || "";
  $("mealModal").showModal();
}

async function saveMeal(e) {
  e.preventDefault();
  const id = $("mealId").value || crypto.randomUUID();
  const meal = {
    id,
    name: $("mealName").value.trim(),
    servingQty: Number($("mealServingQty").value),
    servingUnit: $("mealServingUnit").value,
    calories: Number($("mealCalories").value),
    protein: Number($("mealProtein").value || 0),
    category: $("mealCategory").value,
    description: $("mealDescription").value.trim()
  };
  await put(STORES.meals, meal);
  const index = meals.findIndex(m => m.id === id);
  if (index >= 0) meals[index] = meal; else meals.push(meal);
  $("mealModal").close();
  renderAll();
  showToast("Meal saved");
}

async function deleteMeal(id) {
  const meal = meals.find(m => m.id === id);
  if (!meal || !confirm(`Delete "${meal.name}" from your meal database?`)) return;
  await remove(STORES.meals, id);
  meals = meals.filter(m => m.id !== id);
  renderAll();
  showToast("Meal deleted");
}

function quickAddMeal(id) {
  const meal = meals.find(m => m.id === id);
  if (!meal) return;
  $("savedMealSelect").value = id;
  populateFromSavedMeal();
  window.scrollTo({ top: $("entryForm").getBoundingClientRect().top + window.scrollY - 120, behavior: "smooth" });
}

async function deleteEntry(id) {
  if (!confirm("Delete this meal entry?")) return;
  await remove(STORES.entries, id);
  entries = entries.filter(e => e.id !== id);
  renderAll();
  showToast("Entry deleted");
}

async function duplicateEntry(id) {
  const original = entries.find(e => e.id === id);
  if (!original) return;
  const copy = { ...original, id: crypto.randomUUID(), date: selectedDate, createdAt: new Date().toISOString() };
  await put(STORES.entries, copy);
  entries.push(copy);
  renderAll();
  showToast("Entry copied");
}

async function clearSelectedDay() {
  const dayEntries = entries.filter(e => e.date === selectedDate);
  if (!dayEntries.length || !confirm(`Clear all entries for ${formatDate(selectedDate)}?`)) return;
  for (const entry of dayEntries) await remove(STORES.entries, entry.id);
  entries = entries.filter(e => e.date !== selectedDate);
  renderAll();
  showToast("Day cleared");
}

function openGoalEditor() {
  $("goalInput").value = settings.calorieTarget || 2000;
  $("goalModal").showModal();
}

async function saveGoal(e) {
  e.preventDefault();
  settings.calorieTarget = Number($("goalInput").value);
  await put(STORES.settings, { key: "calorieTarget", value: settings.calorieTarget });
  $("goalModal").close();
  renderSummary();
  showToast("Daily target updated");
}

async function toggleTheme() {
  settings.theme = settings.theme === "dark" ? "light" : "dark";
  await put(STORES.settings, { key: "theme", value: settings.theme });
  applyTheme();
}

function applyTheme() {
  document.documentElement.dataset.theme = settings.theme;
}

function shiftDate(days) {
  const d = new Date(selectedDate + "T12:00:00");
  d.setDate(d.getDate() + days);
  selectedDate = toDateInput(d);
  $("logDate").value = selectedDate;
  renderAll();
}

function jumpToDate(date) {
  selectedDate = date;
  $("logDate").value = date;
  renderAll();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function exportBackup() {
  const payload = {
    app: "Calorie Tracker",
    version: 1,
    exportedAt: new Date().toISOString(),
    meals,
    entries,
    progressRecords,
    settings
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `calorie-tracker-backup-${todayString()}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showToast("Backup exported");
}

async function importBackup(e) {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (!Array.isArray(data.meals) || !Array.isArray(data.entries)) throw new Error("Invalid backup");
    if (!confirm("Importing will merge this backup with your current data. Continue?")) return;
    for (const meal of data.meals) await put(STORES.meals, meal);
    for (const entry of data.entries) await put(STORES.entries, entry);
    if (Array.isArray(data.progressRecords)) {
      for (const record of data.progressRecords) await put(STORES.progress, record);
    }
    if (data.settings) {
      for (const [key, value] of Object.entries(data.settings)) await put(STORES.settings, { key, value });
    }
    await loadAllData();
    applyTheme();
    renderAll();
    showToast("Backup imported");
  } catch {
    alert("This backup file could not be imported.");
  } finally {
    e.target.value = "";
  }
}

async function installApp() {
  if (!deferredInstallPrompt) return;
  deferredInstallPrompt.prompt();
  await deferredInstallPrompt.userChoice;
  deferredInstallPrompt = null;
  $("installBtn").hidden = true;
}

function registerServiceWorker() {
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("./service-worker.js");
}

function formatDate(date) {
  return new Intl.DateTimeFormat("en-MU", { weekday: "short", day: "numeric", month: "short", year: "numeric" })
    .format(new Date(date + "T12:00:00"));
}
function todayString() { return toDateInput(new Date()); }
function toDateInput(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}
function showToast(message) {
  const toast = $("toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(showToast.timeout);
  showToast.timeout = setTimeout(() => toast.classList.remove("show"), 2200);
}
function escapeHTML(value = "") {
  return String(value).replace(/[&<>"']/g, char => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#039;" }[char]));
}

window.deleteEntry = deleteEntry;
window.duplicateEntry = duplicateEntry;
window.openMealEditor = openMealEditor;
window.deleteMeal = deleteMeal;
window.quickAddMeal = quickAddMeal;
window.jumpToDate = jumpToDate;
