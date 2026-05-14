/**
 * App.jsx — Smart Calendar with Auto-Scheduling
 *
 * Dependencies (add to package.json):
 *   @fullcalendar/react @fullcalendar/daygrid @fullcalendar/timegrid
 *   @fullcalendar/interaction @fullcalendar/core
 *   lucide-react tailwindcss
 *
 * Scheduling logic lives in ./schedulerUtils.js
 */

import React, { useState, useRef, useCallback, useMemo } from "react";
import FullCalendar from "@fullcalendar/react";
import timeGridPlugin from "@fullcalendar/timegrid";
import dayGridPlugin from "@fullcalendar/daygrid";
import interactionPlugin from "@fullcalendar/interaction";
import {
  Plus,
  RefreshCw,
  Trash2,
  ChevronDown,
  ChevronUp,
  Clock,
  Layers,
  Calendar,
  Zap,
  X,
  Edit3,
} from "lucide-react";

import {
  autoScheduleProject,
  recalculateProject,
} from "./schedulerUtils.js";

// ─── Colour palette for projects ────────────────────────────────────────────
const PROJECT_COLORS = [
  "#6366f1", "#f59e0b", "#10b981", "#ef4444",
  "#8b5cf6", "#06b6d4", "#f97316", "#14b8a6",
];

// ─── Demo seed events ────────────────────────────────────────────────────────
const today = new Date();
const ymd = (d, h, m = 0) => {
  const dt = new Date(d);
  dt.setHours(h, m, 0, 0);
  return dt.toISOString();
};

const SEED_EVENTS = [
  {
    id: "e1",
    title: "Standup",
    start: ymd(today, 9, 30),
    end: ymd(today, 10, 0),
    bufferMinutes: 10,
    color: "#64748b",
    recurrence: { freq: "daily", interval: 1, count: 14 },
  },
  {
    id: "e2",
    title: "Design Review",
    start: ymd(today, 14, 0),
    end: ymd(today, 15, 30),
    bufferMinutes: 15,
    color: "#64748b",
  },
  {
    id: "e3",
    title: "1:1 with Manager",
    start: (() => { const d = new Date(today); d.setDate(d.getDate() + 2); d.setHours(11, 0, 0, 0); return d.toISOString(); })(),
    end:   (() => { const d = new Date(today); d.setDate(d.getDate() + 2); d.setHours(11, 45, 0, 0); return d.toISOString(); })(),
    bufferMinutes: 0,
    color: "#64748b",
    recurrence: { freq: "weekly", interval: 1, count: 8 },
  },
];

// ─── Utilities ───────────────────────────────────────────────────────────────
const uid = () => Math.random().toString(36).slice(2, 9);
const clamp = (v, min, max) => Math.min(Math.max(v, min), max);

// ─── Sub-components ──────────────────────────────────────────────────────────

function SidebarSection({ title, icon: Icon, children, defaultOpen = true }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="mb-4 rounded-xl overflow-hidden border border-slate-700/50">
      <button
        onClick={() => setOpen((o) => !o)}
        className="w-full flex items-center justify-between px-4 py-3 bg-slate-800/80 hover:bg-slate-700/80 transition-colors"
      >
        <span className="flex items-center gap-2 text-sm font-semibold text-slate-200">
          <Icon size={15} className="text-indigo-400" />
          {title}
        </span>
        {open ? <ChevronUp size={14} className="text-slate-400" /> : <ChevronDown size={14} className="text-slate-400" />}
      </button>
      {open && <div className="p-4 bg-slate-900/60">{children}</div>}
    </div>
  );
}

function InputField({ label, type = "number", value, onChange, min, max, step = 1, placeholder }) {
  return (
    <div className="mb-3">
      <label className="block text-xs font-medium text-slate-400 mb-1">{label}</label>
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(type === "number" ? Number(e.target.value) : e.target.value)}
        min={min}
        max={max}
        step={step}
        placeholder={placeholder}
        className="w-full rounded-lg bg-slate-800 border border-slate-700 text-slate-100 text-sm px-3 py-2 focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 placeholder-slate-500 transition-colors"
      />
    </div>
  );
}

function ProjectCard({ project, onDelete, onRecalculate, onHoursChange }) {
  const [extraHours, setExtraHours] = useState(0);
  const [expanded, setExpanded] = useState(false);

  const handleAddHours = () => {
    if (extraHours <= 0) return;
    onHoursChange(project.id, project.totalHours + extraHours);
    setExtraHours(0);
  };

  const usedHours = (project.allocatedMinutes || 0) / 60;
  const pct = Math.min(100, (usedHours / project.totalHours) * 100);

  return (
    <div
      className="rounded-xl overflow-hidden border mb-3 transition-all"
      style={{ borderColor: `${project.color}40` }}
    >
      {/* Header */}
      <div
        className="flex items-center justify-between px-3 py-2 cursor-pointer"
        style={{ background: `${project.color}18` }}
        onClick={() => setExpanded((e) => !e)}
      >
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="w-3 h-3 rounded-full shrink-0"
            style={{ background: project.color }}
          />
          <span className="text-sm font-semibold text-slate-200 truncate">{project.title}</span>
        </div>
        <div className="flex items-center gap-1">
          <span className="text-xs text-slate-400">{project.totalHours}h</span>
          {expanded ? <ChevronUp size={13} className="text-slate-400" /> : <ChevronDown size={13} className="text-slate-400" />}
        </div>
      </div>

      {/* Progress bar */}
      <div className="h-1 bg-slate-800">
        <div
          className="h-1 transition-all duration-500"
          style={{ width: `${pct}%`, background: project.color }}
        />
      </div>

      {expanded && (
        <div className="p-3 bg-slate-900/80 space-y-2">
          <div className="grid grid-cols-2 gap-2 text-xs text-slate-400">
            <span>Min session: <b className="text-slate-300">{project.minSessionMinutes}m</b></span>
            <span>Max session: <b className="text-slate-300">{project.maxSessionMinutes}m</b></span>
            <span>Work hours: <b className="text-slate-300">{project.workdayStartHour}:00–{project.workdayEndHour}:00</b></span>
            <span>Allocated: <b className="text-slate-300">{usedHours.toFixed(1)}h / {project.totalHours}h</b></span>
          </div>

          {/* Add hours */}
          <div className="flex gap-2 items-end pt-1">
            <div className="flex-1">
              <label className="block text-xs text-slate-500 mb-1">+ Ore extra</label>
              <input
                type="number"
                min={0}
                value={extraHours}
                onChange={(e) => setExtraHours(Number(e.target.value))}
                className="w-full rounded-lg bg-slate-800 border border-slate-700 text-slate-100 text-sm px-2 py-1.5 focus:outline-none focus:border-indigo-500"
              />
            </div>
            <button
              onClick={handleAddHours}
              className="flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg font-semibold transition-all hover:brightness-110"
              style={{ background: project.color, color: "#fff" }}
            >
              <Plus size={12} /> Aggiungi
            </button>
          </div>

          {/* Actions */}
          <div className="flex gap-2 pt-1">
            <button
              onClick={() => onRecalculate(project.id)}
              className="flex-1 flex items-center justify-center gap-1 text-xs py-1.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-slate-200 font-medium transition-colors"
            >
              <RefreshCw size={12} /> Ricalcola
            </button>
            <button
              onClick={() => onDelete(project.id)}
              className="flex items-center justify-center gap-1 text-xs px-3 py-1.5 rounded-lg bg-red-950 hover:bg-red-900 text-red-300 font-medium transition-colors"
            >
              <Trash2 size={12} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Event Content renderer for FullCalendar ─────────────────────────────────
function renderEventContent(eventInfo) {
  const { event } = eventInfo;
  const isProject = event.extendedProps?.isProjectBlock;
  const bufferMin = event.extendedProps?.bufferMinutes || 0;

  return (
    <div className="relative w-full h-full overflow-hidden rounded-sm px-1.5 pt-0.5">
      <div className="flex items-start gap-1">
        {isProject && <Zap size={10} className="mt-0.5 shrink-0 opacity-80" />}
        <span className="text-[11px] font-semibold leading-tight line-clamp-2">
          {event.title}
        </span>
      </div>
      {bufferMin > 0 && (
        <div
          className="absolute bottom-0 left-0 right-0 flex items-center justify-center"
          style={{
            height: `${Math.min(bufferMin * 0.8, 24)}px`,
            background: "rgba(0,0,0,0.25)",
            borderTop: "1px dashed rgba(255,255,255,0.3)",
          }}
        >
          <span className="text-[9px] opacity-60">+{bufferMin}m buffer</span>
        </div>
      )}
    </div>
  );
}

// ─── Main App ────────────────────────────────────────────────────────────────
export default function App() {
  const calendarRef = useRef(null);
  const [events, setEvents] = useState(SEED_EVENTS);
  const [projects, setProjects] = useState([]);
  const [colorIdx, setColorIdx] = useState(0);
  const [notification, setNotification] = useState(null);

  // New project form state
  const [form, setForm] = useState({
    title: "",
    totalHours: 10,
    minSessionMinutes: 30,
    maxSessionMinutes: 120,
    workdayStartHour: 9,
    workdayEndHour: 18,
  });

  const notify = (msg, type = "success") => {
    setNotification({ msg, type });
    setTimeout(() => setNotification(null), 3000);
  };

  // Convert raw events → FullCalendar format, with virtual buffer display
  const fcEvents = useMemo(() => {
    return events.map((e) => {
      const bufMin = e.bufferMinutes || 0;
      const startDt = new Date(e.start);
      const endDt = new Date(e.end);

      // We extend the visual end to include the buffer so FullCalendar shows it
      const visualEnd = new Date(endDt.getTime() + bufMin * 60000);

      return {
        id: e.id,
        title: e.title,
        start: startDt,
        end: visualEnd,      // visual end includes buffer
        backgroundColor: e.color || "#6366f1",
        borderColor: e.color || "#6366f1",
        extendedProps: {
          bufferMinutes: bufMin,
          trueEnd: endDt,
          isProjectBlock: e.isProjectBlock || false,
          projectId: e.projectId,
        },
      };
    });
  }, [events]);

  // ── Add new project & schedule immediately ────────────────────────────────
  const handleAddProject = useCallback(() => {
    if (!form.title.trim()) { notify("Inserisci un nome per il progetto", "error"); return; }
    if (form.totalHours <= 0) { notify("Ore totali deve essere > 0", "error"); return; }

    const color = PROJECT_COLORS[colorIdx % PROJECT_COLORS.length];
    const newProject = {
      id: uid(),
      ...form,
      color,
      allocatedMinutes: 0,
    };

    const now = new Date();
    const horizon = new Date(now);
    horizon.setDate(horizon.getDate() + 60); // 60-day planning horizon

    const newBlocks = autoScheduleProject(
      newProject,
      events,
      now,
      horizon
    );

    const allocatedMinutes = newBlocks.reduce(
      (acc, b) => acc + (new Date(b.end) - new Date(b.start)) / 60000,
      0
    );

    setProjects((prev) => [...prev, { ...newProject, allocatedMinutes }]);
    setEvents((prev) => [...prev, ...newBlocks]);
    setColorIdx((i) => i + 1);
    setForm({
      title: "",
      totalHours: 10,
      minSessionMinutes: 30,
      maxSessionMinutes: 120,
      workdayStartHour: 9,
      workdayEndHour: 18,
    });
    notify(`✓ ${newProject.title}: ${newBlocks.length} blocchi programmati`);
  }, [form, events, colorIdx]);

  // ── Delete project & its blocks ───────────────────────────────────────────
  const handleDeleteProject = useCallback((projectId) => {
    setProjects((prev) => prev.filter((p) => p.id !== projectId));
    setEvents((prev) => prev.filter((e) => e.projectId !== projectId));
    notify("Progetto rimosso");
  }, []);

  // ── Recalculate future blocks for a project ───────────────────────────────
  const handleRecalculate = useCallback((projectId) => {
    const project = projects.find((p) => p.id === projectId);
    if (!project) return;

    const now = new Date();
    const horizon = new Date(now);
    horizon.setDate(horizon.getDate() + 60);

    const { toRemove, toAdd } = recalculateProject(project, events, now, horizon);

    const allocatedMinutes = toAdd.reduce(
      (acc, b) => acc + (new Date(b.end) - new Date(b.start)) / 60000,
      0
    );

    setEvents((prev) => [
      ...prev.filter((e) => !toRemove.includes(e.id)),
      ...toAdd,
    ]);
    setProjects((prev) =>
      prev.map((p) => (p.id === projectId ? { ...p, allocatedMinutes } : p))
    );
    notify(`✓ Ricalcolato: ${toAdd.length} nuovi blocchi`);
  }, [projects, events]);

  // ── Add hours to project ──────────────────────────────────────────────────
  const handleHoursChange = useCallback((projectId, newTotalHours) => {
    setProjects((prev) =>
      prev.map((p) => (p.id === projectId ? { ...p, totalHours: newTotalHours } : p))
    );
    // Immediately recalculate
    setTimeout(() => handleRecalculate(projectId), 0);
  }, [handleRecalculate]);

  // ── Recalculate ALL projects ──────────────────────────────────────────────
  const handleRecalculateAll = useCallback(() => {
    for (const p of projects) handleRecalculate(p.id);
    notify("✓ Tutti i progetti ricalcolati");
  }, [projects, handleRecalculate]);

  // ── Event drag/resize (editable blocks) ──────────────────────────────────
  const handleEventChange = useCallback((changeInfo) => {
    const { id, start, end } = changeInfo.event;
    setEvents((prev) =>
      prev.map((e) =>
        e.id === id ? { ...e, start: start.toISOString(), end: end.toISOString() } : e
      )
    );
  }, []);

  return (
    <div className="flex h-screen bg-slate-950 text-slate-100 font-sans overflow-hidden">
      {/* ── Sidebar ─────────────────────────────────────────────────────── */}
      <aside className="w-80 shrink-0 flex flex-col border-r border-slate-800 bg-slate-950 overflow-y-auto">
        {/* Logo */}
        <div className="px-5 py-4 border-b border-slate-800">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-indigo-600 flex items-center justify-center">
              <Calendar size={15} className="text-white" />
            </div>
            <div>
              <h1 className="text-sm font-bold text-white leading-none">SmartCal</h1>
              <p className="text-[10px] text-slate-500 mt-0.5">Auto-Scheduler</p>
            </div>
          </div>
        </div>

        <div className="p-4 flex-1">
          {/* New Project form */}
          <SidebarSection title="Nuovo Progetto" icon={Plus}>
            <InputField
              label="Nome progetto"
              type="text"
              value={form.title}
              onChange={(v) => setForm((f) => ({ ...f, title: v }))}
              placeholder="Es. Refactoring Backend"
            />
            <InputField
              label="Ore totali"
              value={form.totalHours}
              onChange={(v) => setForm((f) => ({ ...f, totalHours: v }))}
              min={1} max={500} step={0.5}
            />
            <div className="grid grid-cols-2 gap-2">
              <InputField
                label="Min sessione (min)"
                value={form.minSessionMinutes}
                onChange={(v) => setForm((f) => ({ ...f, minSessionMinutes: v }))}
                min={15} max={240}
              />
              <InputField
                label="Max sessione (min)"
                value={form.maxSessionMinutes}
                onChange={(v) => setForm((f) => ({ ...f, maxSessionMinutes: v }))}
                min={30} max={480}
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <InputField
                label="Inizio giornata (h)"
                value={form.workdayStartHour}
                onChange={(v) => setForm((f) => ({ ...f, workdayStartHour: clamp(v, 0, 23) }))}
                min={0} max={23}
              />
              <InputField
                label="Fine giornata (h)"
                value={form.workdayEndHour}
                onChange={(v) => setForm((f) => ({ ...f, workdayEndHour: clamp(v, 1, 24) }))}
                min={1} max={24}
              />
            </div>
            <button
              onClick={handleAddProject}
              className="w-full mt-1 flex items-center justify-center gap-2 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold transition-all shadow-lg shadow-indigo-900/30"
            >
              <Zap size={14} /> Pianifica Progetto
            </button>
          </SidebarSection>

          {/* Projects list */}
          {projects.length > 0 && (
            <SidebarSection title="Progetti Attivi" icon={Layers}>
              {projects.map((p) => (
                <ProjectCard
                  key={p.id}
                  project={p}
                  onDelete={handleDeleteProject}
                  onRecalculate={handleRecalculate}
                  onHoursChange={handleHoursChange}
                />
              ))}
            </SidebarSection>
          )}

          {/* Legend */}
          <SidebarSection title="Legenda" icon={Clock} defaultOpen={false}>
            <div className="space-y-2 text-xs text-slate-400">
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded-sm bg-slate-500 shrink-0" />
                Evento regolare
              </div>
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded-sm bg-indigo-500 shrink-0" />
                Blocco progetto auto-schedulato
              </div>
              <div className="flex items-center gap-2">
                <span className="w-12 h-3 rounded-sm shrink-0 relative overflow-hidden border border-dashed border-slate-500">
                  <span className="absolute bottom-0 left-0 right-0 h-1/2 bg-black/30" />
                </span>
                Buffer post-evento (area tratteggiata)
              </div>
            </div>
          </SidebarSection>
        </div>

        {/* Footer action */}
        <div className="p-4 border-t border-slate-800">
          <button
            onClick={handleRecalculateAll}
            className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-sm font-medium transition-colors"
          >
            <RefreshCw size={14} /> Ricalcola Tutti gli Slot
          </button>
        </div>
      </aside>

      {/* ── Calendar ────────────────────────────────────────────────────── */}
      <main className="flex-1 min-w-0 flex flex-col overflow-hidden">
        {/* Notification toast */}
        {notification && (
          <div
            className={`absolute top-4 right-4 z-50 flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium shadow-xl transition-all animate-fade-in ${
              notification.type === "error"
                ? "bg-red-950 text-red-200 border border-red-800"
                : "bg-emerald-950 text-emerald-200 border border-emerald-800"
            }`}
          >
            {notification.msg}
            <button onClick={() => setNotification(null)}>
              <X size={13} />
            </button>
          </div>
        )}

        <div className="flex-1 p-4 overflow-hidden">
          <style>{`
            /* FullCalendar dark theme overrides */
            .fc { height: 100%; font-family: inherit; }
            .fc-theme-standard .fc-scrollgrid { border-color: #1e293b; }
            .fc-theme-standard td, .fc-theme-standard th { border-color: #1e293b; }
            .fc .fc-toolbar { margin-bottom: 12px; }
            .fc .fc-toolbar-title { font-size: 1rem; font-weight: 700; color: #e2e8f0; }
            .fc .fc-button { background: #1e293b; border: 1px solid #334155; color: #94a3b8; font-size: 12px; padding: 5px 12px; border-radius: 8px; transition: all .2s; }
            .fc .fc-button:hover { background: #334155; color: #e2e8f0; border-color: #475569; }
            .fc .fc-button-primary:not(:disabled).fc-button-active,
            .fc .fc-button-primary:not(:disabled):active { background: #4f46e5; border-color: #6366f1; color: #fff; }
            .fc .fc-col-header-cell { background: #0f172a; }
            .fc .fc-col-header-cell-cushion { color: #64748b; font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: .05em; padding: 8px 4px; text-decoration: none; }
            .fc .fc-timegrid-slot-label { color: #475569; font-size: 11px; }
            .fc .fc-timegrid-now-indicator-line { border-color: #f59e0b; }
            .fc .fc-timegrid-now-indicator-arrow { border-color: #f59e0b; }
            .fc-scrollgrid-section-body .fc-scroller { background: #0f172a; }
            .fc .fc-timegrid-col.fc-day-today { background: rgba(99,102,241,0.04); }
            .fc .fc-daygrid-day.fc-day-today { background: rgba(99,102,241,0.04); }
            .fc-event { border-radius: 6px !important; border: none !important; }
            .fc-event-main { overflow: hidden; }
            .fc-timegrid-event-harness { margin-right: 2px; }
          `}</style>
          <FullCalendar
            ref={calendarRef}
            plugins={[timeGridPlugin, dayGridPlugin, interactionPlugin]}
            initialView="timeGridWeek"
            headerToolbar={{
              left: "prev,next today",
              center: "title",
              right: "timeGridWeek,timeGridDay,dayGridMonth",
            }}
            events={fcEvents}
            eventContent={renderEventContent}
            editable={true}
            eventDrop={handleEventChange}
            eventResize={handleEventChange}
            slotMinTime="07:00:00"
            slotMaxTime="22:00:00"
            slotDuration="00:30:00"
            snapDuration="00:15:00"
            allDaySlot={false}
            nowIndicator={true}
            height="100%"
            eventMinHeight={24}
          />
        </div>
      </main>
    </div>
  );
}
