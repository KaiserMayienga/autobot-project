// Simple drag‑and‑drop Kanban board with add/delete buttons and localStorage persistence
// ------------------------------------------------------------
// Expected HTML structure (example):
// <div id="board">
//   <div class="column" data-status="todo"><h2>To Do</h2></div>
//   <div class="column" data-status="inprogress"><h2>In Progress</h2></div>
//   <div class="column" data-status="done"><h2>Done</h2></div>
// </div>
// ------------------------------------------------------------

(() => {
  const STORAGE_KEY = "kanbanTasks";
  const STATUS_ORDER = ["todo", "inprogress", "done"];

  // -----------------------------------------------------------------
  // Utility functions
  // -----------------------------------------------------------------
  const uuid = () => crypto.randomUUID();

  const loadTasks = () => {
    const raw = localStorage.getItem(STORAGE_KEY);
    try {
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  };

  const saveTasks = (tasks) => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
  };

  // -----------------------------------------------------------------
  // Rendering
  // -----------------------------------------------------------------
  const renderBoard = () => {
    const board = document.getElementById("board");
    if (!board) return console.error("#board element not found");

    // Clear existing content
    board.innerHTML = "";

    const tasks = loadTasks();

    STATUS_ORDER.forEach((status) => {
      const column = document.createElement("div");
      column.className = "column";
      column.dataset.status = status;
      column.draggable = false;

      const title = document.createElement("h2");
      title.textContent = {
        todo: "To Do",
        inprogress: "In Progress",
        done: "Done",
      }[status];
      column.appendChild(title);

      // Add Task button
      const addBtn = document.createElement("button");
      addBtn.textContent = "+ Add Task";
      addBtn.className = "add-task";
      addBtn.addEventListener("click", () => addTask(status));
      column.appendChild(addBtn);

      // Container for cards
      const container = document.createElement("div");
      container.className = "card-container";
      container.addEventListener("dragover", (e) => e.preventDefault());
      container.addEventListener("drop", (e) => handleDrop(e, status));
      column.appendChild(container);

      // Render cards belonging to this status
      tasks
        .filter((t) => t.status === status)
        .forEach((task) => {
          const card = document.createElement("div");
          card.className = "card";
          card.draggable = true;
          card.dataset.id = task.id;
          card.textContent = task.title;
          card.addEventListener("dragstart", handleDragStart);

          // Delete button (small × on the right)
          const del = document.createElement("button");
          del.className = "delete-task";
          del.textContent = "×";
          del.title = "Delete task";
          del.addEventListener("click", (e) => {
            e.stopPropagation();
            deleteTask(task.id);
          });
          card.appendChild(del);

          container.appendChild(card);
        });

      board.appendChild(column);
    });
  };

  // -----------------------------------------------------------------
  // Task manipulation
  // -----------------------------------------------------------------
  const addTask = (status) => {
    const title = prompt("Task title:");
    if (!title) return;
    const tasks = loadTasks();
    tasks.push({ id: uuid(), title: title.trim(), status });
    saveTasks(tasks);
    renderBoard();
  };

  const deleteTask = (id) => {
    let tasks = loadTasks();
    tasks = tasks.filter((t) => t.id !== id);
    saveTasks(tasks);
    renderBoard();
  };

  // -----------------------------------------------------------------
  // Drag & Drop handlers
  // -----------------------------------------------------------------
  let draggedId = null;

  const handleDragStart = (e) => {
    draggedId = e.currentTarget.dataset.id;
    e.dataTransfer.setData("text/plain", draggedId);
    // optional visual cue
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

  // Cleanup visual cue after drag ends
  document.addEventListener("dragend", (e) => {
    if (e.target.classList.contains("card")) {
      e.target.classList.remove("dragging");
    }
    draggedId = null;
  });

  // -----------------------------------------------------------------
  // Initialise
  // -----------------------------------------------------------------
  document.addEventListener("DOMContentLoaded", renderBoard);
})();
