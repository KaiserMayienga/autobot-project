// Kanban board with drag & drop, a card editor modal, task priority
// badges (High / Medium / Low), due dates, labels, a search filter bar,
// custom columns, column renaming, and a live clock.
// ------------------------------------------------------------
(function () {
  "use strict";

  const STORAGE_KEY = "kanbanTasks";
  const COLUMNS_KEY = "kanbanColumns";
  const STATUS_ORDER = ["todo", "inprogress", "done"];
  const PRIORITY_ORDER = ["high", "medium", "low"];
  const PRIORITY_LABELS = { high: "High", medium: "Medium", low: "Low" };
  const LABEL_ORDER = ["urgent", "important", "normal", "low"];
  const LABEL_TITLES = { urgent: "Urgent", important: "Important", normal: "Normal", low: "Low" };
  const STATUS_TITLES = { todo: "To Do", inprogress: "In Progress", done: "Done" };

  const uuid = () => crypto.randomUUID();

  // -----------------------------------------------------------------
  // Small helpers
  // -----------------------------------------------------------------
  const pad = (n) => String(n).padStart(2, "0");
  const toISODate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const daysFromNow = (n) => {
    const d = new Date();
    d.setDate(d.getDate() + n);
    return toISODate(d);
  };

  // -----------------------------------------------------------------
  // Storage
  // -----------------------------------------------------------------
  const saveTasks = (tasks) => localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));

  const normalizeTask = (t) => {
    if (!t || typeof t !== "object") return null;
    return {
      id: t.id ? t.id : uuid(),
      title: typeof t.title === "string" && t.title.trim() ? t.title.trim() : "Untitled",
      description: typeof t.description === "string" ? t.description : "",
      status: typeof t.status === "string" && t.status ? t.status : "todo",
      label: LABEL_ORDER.includes(t.label) ? t.label : "",
      priority: PRIORITY_ORDER.includes(t.priority) ? t.priority : "medium",
      due: typeof t.due === "string" ? t.due : "",
      createdAt: t.createdAt || new Date().toISOString(),
    };
  };

  const SEED_TASKS = [
    { title: "Design landing page", description: "Wireframes for the marketing page", status: "todo", label: "important", priority: "high", due: daysFromNow(5) },
    { title: "Set up CI pipeline", status: "inprogress", label: "normal", priority: "medium", due: daysFromNow(2) },
    { title: "Write API docs", status: "todo", priority: "low", due: daysFromNow(-2) },
    { title: "Review pull requests", status: "inprogress", priority: "high", description: "Check failing tests" },
    { title: "Update dependencies", status: "done", priority: "medium" },
  ];

  const loadTasks = () => {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === null) {
      // Seed example tasks on first run so the board (and its features) is usable.
      const seeded = SEED_TASKS.map(normalizeTask).filter(Boolean);
      saveTasks(seeded);
      return seeded;
    }
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.map(normalizeTask).filter(Boolean);
    } catch {
      return [];
    }
  };

  // Custom columns are stored as [{ id, title }]; older data may be plain ids.
  const loadExtraColumns = () => {
    try {
      const raw = localStorage.getItem(COLUMNS_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed
        .map((c) => {
          if (typeof c === "string") return { id: c, title: c };
          if (c && typeof c === "object" && typeof c.id === "string") {
            const title = typeof c.title === "string" && c.title.trim() ? c.title.trim() : c.id;
            return { id: c.id, title };
          }
          return null;
        })
        .filter(Boolean);
    } catch {
      return [];
    }
  };

  const saveExtraColumns = (columns) => localStorage.setItem(COLUMNS_KEY, JSON.stringify(columns));

  let extraColumns = loadExtraColumns();
  let searchQuery = "";

  // -----------------------------------------------------------------
  // Column helpers
  // -----------------------------------------------------------------
  const findColumn = (id) => extraColumns.find((c) => c.id === id) || null;
  const columnTitleFor = (status) => {
    if (STATUS_TITLES[status]) return STATUS_TITLES[status];
    const col = findColumn(status);
    return col ? col.title : status;
  };
  const allStatuses = () => STATUS_ORDER.concat(extraColumns.map((c) => c.id));

  const nextColumnId = () => {
    const max = extraColumns.reduce((m, c) => {
      const match = /(\d+)$/.exec(c.id);
      return match ? Math.max(m, parseInt(match[1], 10)) : m;
    }, 0);
    return "custom" + (max + 1);
  };

  const addColumn = (name) => {
    const title = (name || "").trim();
    if (!title) return null;
    const status = nextColumnId();
    extraColumns = extraColumns.concat([{ id: status, title: title }]);
    saveExtraColumns(extraColumns);
    return status;
  };

  const setColumnTitle = (id, title) => {
    const col = findColumn(id);
    if (!col || !title) return;
    col.title = title;
    saveExtraColumns(extraColumns);
  };

  const deleteColumn = (id) => {
    extraColumns = extraColumns.filter((c) => c.id !== id);
    saveExtraColumns(extraColumns);
    const tasks = loadTasks();
    if (tasks.some((t) => t.status === id)) {
      tasks.forEach((t) => { if (t.status === id) t.status = "todo"; });
      saveTasks(tasks);
    }
  };

  // -----------------------------------------------------------------
  // Domain helpers
  // -----------------------------------------------------------------
  const isOverdue = (task) => {
    if (!task.due || task.status === "done") return false;
    return task.due < toISODate(new Date());
  };

  const taskMatchesQuery = (task, query) => {
    const q = query.toLowerCase();
    const fields = [
      task.title,
      task.description,
      task.label ? LABEL_TITLES[task.label] : "",
      PRIORITY_LABELS[task.priority] || "",
    ];
    return fields.some((f) => f && f.toLowerCase().includes(q));
  };

  // -----------------------------------------------------------------
  // Task operations
  // -----------------------------------------------------------------
  const deleteTask = (id) => {
    const tasks = loadTasks();
    const next = tasks.filter((t) => t.id !== id);
    saveTasks(next);
    renderBoard();
  };

  // -----------------------------------------------------------------
  // Drag & drop
  // -----------------------------------------------------------------
  let draggedId = null;

  const handleDragStart = (e) => {
    draggedId = e.currentTarget.dataset.id;
    e.dataTransfer.setData("text/plain", draggedId);
    e.currentTarget.classList.add("dragging");
  };

  const handleDrop = (e, targetStatus) => {
    e.preventDefault();
    const id = e.dataTransfer.getData("text/plain") || draggedId;
    if (!id) return;
    const tasks = loadTasks();
    const task = tasks.find((t) => t.id === id);
    if (task && task.status !== targetStatus) {
      task.status = targetStatus;
      saveTasks(tasks);
      renderBoard();
    }
  };

  // Clean up the drag visual cue once a drag ends anywhere.
  document.addEventListener("dragend", (e) => {
    if (e.target && e.target.classList && e.target.classList.contains("card")) {
      e.target.classList.remove("dragging");
    }
    draggedId = null;
  });

  // -----------------------------------------------------------------
  // Rendering
  // -----------------------------------------------------------------
  const renderCard = (task) => {
    const card = document.createElement("div");
    card.className = "card";
    card.draggable = true;
    card.dataset.id = task.id;
    card.addEventListener("dragstart", handleDragStart);
    card.addEventListener("click", (e) => {
      if (e.target && e.target.closest && e.target.closest(".delete-task")) return;
      openEditor({ task: task });
    });

    // Title
    const titleEl = document.createElement("span");
    titleEl.className = "card-text";
    titleEl.textContent = task.title;
    card.appendChild(titleEl);

    // Label badge (if any)
    if (task.label) {
      const labelEl = document.createElement("span");
      labelEl.className = "card-label " + task.label;
      labelEl.textContent = LABEL_TITLES[task.label];
      card.appendChild(labelEl);
    }

    // Priority badge (High / Medium / Low)
    const priorityEl = document.createElement("span");
    priorityEl.className = "priority-badge priority-" + task.priority;
    priorityEl.textContent = PRIORITY_LABELS[task.priority] || "Medium";
    card.appendChild(priorityEl);

    // Due date (if any)
    if (task.due) {
      const dueEl = document.createElement("span");
      dueEl.className = "due-date";
      if (isOverdue(task)) dueEl.classList.add("overdue");
      dueEl.textContent = "Due: " + task.due;
      card.appendChild(dueEl);
    }

    // Description (if any)
    if (task.description) {
      const desc = document.createElement("p");
      desc.className = "card-desc";
      desc.textContent = task.description;
      card.appendChild(desc);
    }

    // Delete button
    const del = document.createElement("button");
    del.type = "button";
    del.className = "delete-task";
    del.textContent = "×";
    del.title = "Delete task";
    del.addEventListener("click", (e) => {
      e.stopPropagation();
      deleteTask(task.id);
    });
    card.appendChild(del);

    return card;
  };

  // -----------------------------------------------------------------
  // Column header menu and inline title editing
  // -----------------------------------------------------------------
  const setColumnMenuOpen = (wrap, open) => {
    const btn = wrap.querySelector(".column-menu");
    const menu = wrap.querySelector(".column-menu-items");
    if (btn) btn.setAttribute("aria-expanded", open ? "true" : "false");
    if (menu) menu.style.display = open ? "block" : "none";
  };

  const beginColumnTitleEdit = (status) => {
    const column = document.querySelector('.column[data-status="' + status + '"]');
    if (!column) return;
    const header = column.querySelector(".column-header");
    if (!header) return;
    if (header.querySelector("input.column-title-input")) return;
    const h2 = header.querySelector(".column-title");
    if (!h2) return;

    const input = document.createElement("input");
    input.type = "text";
    input.className = "column-title-input";
    input.value = h2.textContent;
    h2.replaceWith(input);
    input.focus();
    input.select();

    let done = false;
    const commit = (save) => {
      if (done) return;
      done = true;
      input.remove();
      if (save) setColumnTitle(status, input.value.trim());
      renderBoard();
    };
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        commit(true);
      } else if (e.key === "Escape") {
        e.preventDefault();
        commit(false);
      }
    });
    input.addEventListener("blur", () => commit(false));
  };

  const createColumnMenu = (status) => {
    const wrap = document.createElement("div");
    wrap.className = "column-menu-wrap";

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "column-menu";
    btn.textContent = "⋮";
    btn.title = "Column options";
    btn.setAttribute("aria-haspopup", "menu");
    btn.setAttribute("aria-expanded", "false");

    const menu = document.createElement("div");
    menu.className = "column-menu-items";
    menu.style.display = "none";

    const renameItem = document.createElement("button");
    renameItem.type = "button";
    renameItem.className = "column-menu-item";
    renameItem.textContent = "Rename";
    renameItem.addEventListener("click", () => {
      setColumnMenuOpen(wrap, false);
      beginColumnTitleEdit(status);
    });

    const isCustom = findColumn(status) !== null;
    if (isCustom) {
      const delItem = document.createElement("button");
      delItem.type = "button";
      delItem.className = "column-menu-item danger";
      delItem.textContent = "Delete Column";
      delItem.addEventListener("click", () => {
        setColumnMenuOpen(wrap, false);
        const title = columnTitleFor(status);
        if (confirm('Delete column "' + title + '"? Tasks in this column will move to To Do.')) {
          deleteColumn(status);
          renderBoard();
        }
      });
      menu.appendChild(delItem);
    }

    menu.appendChild(renameItem);

    wrap.appendChild(btn);
    wrap.appendChild(menu);

    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const open = btn.getAttribute("aria-expanded") !== "true";
      // Close any other open menu.
      document.querySelectorAll(".column-menu-items").forEach((m) => { m.style.display = "none"; });
      document.querySelectorAll('.column-menu[aria-expanded="true"]').forEach((b) => b.setAttribute("aria-expanded", "false"));
      if (open) setColumnMenuOpen(wrap, true);
    });

    return wrap;
  };

  // -----------------------------------------------------------------
  // Board rendering
  // -----------------------------------------------------------------
  const renderBoard = () => {
    const board = document.getElementById("board");
    if (!board) return console.error("#board element not found");

    // Clear existing content
    board.innerHTML = "";

    const tasks = loadTasks();
    const query = searchQuery.trim();
    const visible = query ? tasks.filter((t) => taskMatchesQuery(t, query)) : tasks;

    if (visible.length === 0) {
      const empty = document.createElement("div");
      empty.className = "empty-state";
      empty.textContent = query ? "No tasks match your search." : "No tasks yet. Use “+ New Card” to create one.";
      board.appendChild(empty);
      return;
    }

    const statuses = allStatuses();

    statuses.forEach((status) => {
      const column = document.createElement("div");
      column.className = "column";
      column.dataset.status = status;

      // Column header (title + count + menu)
      const header = document.createElement("div");
      header.className = "column-header";

      const colTitle = document.createElement("h2");
      colTitle.className = "column-title";
      colTitle.textContent = columnTitleFor(status);
      colTitle.title = "Double-click to rename";
      colTitle.addEventListener("dblclick", () => beginColumnTitleEdit(status));
      header.appendChild(colTitle);

      const count = document.createElement("span");
      count.className = "count";
      count.textContent = String(visible.filter((t) => t.status === status).length);
      header.appendChild(count);

      header.appendChild(createColumnMenu(status));
      column.appendChild(header);

      // Column body + card container
      const body = document.createElement("div");
      body.className = "column-body";
      const container = document.createElement("div");
      container.className = "card-container";
      container.addEventListener("dragover", (e) => e.preventDefault());
      container.addEventListener("drop", (e) => handleDrop(e, status));
      body.appendChild(container);

      // Column footer with the inline "+ Add Task" button
      const footer = document.createElement("div");
      footer.className = "column-footer";
      const addInline = document.createElement("button");
      addInline.type = "button";
      addInline.className = "add-card-inline";
      addInline.textContent = "+ Add Task";
      addInline.addEventListener("click", () => openEditor({ status: status }));
      footer.appendChild(addInline);

      column.appendChild(body);
      column.appendChild(footer);

      // Highlight column while a card is dragged over it
      column.addEventListener("dragover", (e) => {
        e.preventDefault();
        column.classList.add("drag-over");
      });
      column.addEventListener("dragleave", () => column.classList.remove("drag-over"));
      column.addEventListener("drop", (e) => {
        e.preventDefault();
        handleDrop(e, status);
        column.classList.remove("drag-over");
      });

      // Render cards belonging to this status
      visible
        .filter((t) => t.status === status)
        .forEach((task) => {
          container.appendChild(renderCard(task));
        });

      board.appendChild(column);
    });
  };

  // -----------------------------------------------------------------
  // Card editor modal
  // -----------------------------------------------------------------
  const modal = document.getElementById("modal");
  let modalState = null;

  const openEditor = (opts) => {
    const task = opts && opts.task ? opts.task : null;
    modalState = { task: task, status: opts && opts.status ? opts.status : null };

    const modalTitle = document.getElementById("modal-title");
    if (modalTitle) modalTitle.textContent = task ? "Edit Card" : "New Card";

    const titleInput = document.getElementById("card-title");
    if (titleInput) titleInput.value = task ? task.title : "";

    const descInput = document.getElementById("card-desc");
    if (descInput) descInput.value = task ? task.description : "";

    const labelSelect = document.getElementById("card-label");
    if (labelSelect) labelSelect.value = task && task.label ? task.label : "";

    const prioritySelect = document.getElementById("card-priority");
    if (prioritySelect) prioritySelect.value = task && task.priority ? task.priority : "medium";

    const dueInput = document.getElementById("card-due");
    if (dueInput) dueInput.value = task && task.due ? task.due : "";

    if (modal) modal.classList.remove("hidden");
  };

  const closeModal = () => {
    if (modal) modal.classList.add("hidden");
  };

  const getFieldValue = (id) => {
    const el = document.getElementById(id);
    return el && el.value ? el.value : "";
  };

  const saveCard = () => {
    const title = getFieldValue("card-title").trim();
    if (!title) {
      alert("Task title is required.");
      return;
    }
    const tasks = loadTasks();
    if (modalState && modalState.task) {
      const task = tasks.find((t) => t.id === modalState.task.id);
      if (task) {
        task.title = title;
        task.description = getFieldValue("card-desc").trim();
        task.label = getFieldValue("card-label");
        task.priority = getFieldValue("card-priority") || "medium";
        task.due = getFieldValue("card-due");
      }
    } else {
      tasks.push({
        id: uuid(),
        title: title,
        description: getFieldValue("card-desc").trim(),
        status: modalState && modalState.status ? modalState.status : "todo",
        label: getFieldValue("card-label"),
        priority: getFieldValue("card-priority") || "medium",
        due: getFieldValue("card-due"),
        createdAt: new Date().toISOString(),
      });
    }
    saveTasks(tasks);
    closeModal();
    renderBoard();
  };

  const deleteCard = () => {
    if (!modalState || !modalState.task) return;
    if (!confirm("Delete task \"" + modalState.task.title + "\"?")) return;
    const tasks = loadTasks();
    const next = tasks.filter((t) => t.id !== modalState.task.id);
    saveTasks(next);
    closeModal();
    renderBoard();
  };

  // -----------------------------------------------------------------
  // Event wiring
  // -----------------------------------------------------------------
  const bindClick = (id, handler) => {
    const el = document.getElementById(id);
    if (el) el.addEventListener("click", handler);
  };

  bindClick("save-card", saveCard);
  bindClick("cancel-card", closeModal);
  bindClick("delete-card", deleteCard);

  const addColumnBtn = document.getElementById("add-column-btn");
  if (addColumnBtn) {
    addColumnBtn.addEventListener("click", () => {
      const name = prompt("Column name:");
      if (!name || !name.trim()) return;
      addColumn(name);
      renderBoard();
    });
  }

  const addCardBtn = document.getElementById("add-card-btn");
  if (addCardBtn) {
    addCardBtn.addEventListener("click", () => openEditor({ status: "todo" }));
  }

  // Search filter bar
  const searchInput = document.getElementById("search");
  if (searchInput) {
    searchInput.addEventListener("input", () => {
      searchQuery = searchInput.value;
      const clearBtn = document.getElementById("clear-search");
      if (clearBtn) clearBtn.hidden = !searchInput.value.trim();
      renderBoard();
    });
  }

  const clearSearchBtn = document.getElementById("clear-search");
  if (clearSearchBtn) {
    clearSearchBtn.addEventListener("click", () => {
      searchInput.value = "";
      searchQuery = "";
      clearSearchBtn.hidden = true;
      renderBoard();
    });
  }

  // Clock
  const clockEl = document.getElementById("clock");
  if (clockEl) {
    const updateClock = () => {
      clockEl.textContent = new Date().toLocaleTimeString();
    };
    updateClock();
    setInterval(updateClock, 1000);
  }

  // Close the modal via the backdrop or the Escape key.
  if (modal) {
    modal.addEventListener("click", (e) => {
      if (e.target === modal) closeModal();
    });
  }
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeModal();
  });

  // Close any open column menu when clicking outside of it.
  document.addEventListener("click", (e) => {
    if (e.target && e.target.closest && e.target.closest(".column-menu-wrap")) return;
    document.querySelectorAll(".column-menu-items").forEach((m) => { m.style.display = "none"; });
    document.querySelectorAll('.column-menu[aria-expanded="true"]').forEach((b) => b.setAttribute("aria-expanded", "false"));
  });

  // -----------------------------------------------------------------
  // Initialise
  // -----------------------------------------------------------------
  const init = () => {
    renderBoard();
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
