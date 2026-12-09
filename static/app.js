let lang = 'ar';
let agents = [];
let providers = [];
let halls = [];
let activeHallId = 'all';
let appConfig = { demo_mode: true, integrations_enabled: false };

function scene3D() {
  const s = window.Khusm3D || window.Army3D || {};
  return {
    syncEmployees: (a) => (s.syncEmployees || s.syncSoldiers || (() => {}))(a),
    syncSoldiers: (a) => (s.syncEmployees || s.syncSoldiers || (() => {}))(a),
    triggerGreeting: (ids, msg) => (s.triggerGreeting || s.triggerSalute || (() => {}))(ids, msg),
    triggerSalute: (ids, msg) => (s.triggerGreeting || s.triggerSalute || (() => {}))(ids, msg),
    setCeoAvatar: (url) => (s.setCommanderAvatar || (() => {}))(url),
    setCommanderAvatar: (url) => (s.setCommanderAvatar || (() => {}))(url),
    setHallTheme: s.setHallTheme || (() => {}),
    focusCamera: s.focusCamera || (() => {}),
    followEmployee: s.followEmployee || (() => {}),
    setQuality: s.setQuality || (() => {}),
  };
}

function toggleHqFullscreen() {
  const stage = document.getElementById('army3dStage');
  if (!stage) return;
  stage.classList.toggle('is-fullscreen');
  window.dispatchEvent(new Event('resize'));
}

const I18N = {
  ar: {
    brandTitle: 'Khusm AI Corporation', brandSub: 'المقر الافتراضي • قاعدة بيانات واحدة',
    navOverview: 'المقر الرئيسي 3D', navAgents: 'الموظفون', navEmployees: 'سجل الموظفين', navMemory: 'المعرفة المؤسسية',
    navKanban: 'لوحة المهام', navApprovals: 'الموافقات', navSettings: 'الإعدادات', navLogs: 'السجلات والاستهلاك',
    theme: 'المظهر', refresh: 'تحديث', office2d: 'المقر الافتراضي 3D',
    chatTitle: 'محادثة مع المدير التنفيذي', verifyLabel: 'تحقق متقاطع', send: 'إرسال',
    agentsTitle: 'إدارة الموظفين', addAgent: 'إضافة موظف', memoryTitle: 'خزنة الميموري الموحد (FTS5)',
    saluteAll: 'تحية صباحية للفريق',
    exportDb: 'تصدير قاعدة البيانات JSON', save: 'حفظ', kanbanTitle: 'لوحة المهام (Attention Board)',
    add: 'إضافة', approvalsTitle: 'طابور الموافقات (تليجرام + الداشبورد)',
    logsTitle: 'السجلات الحية', usageTitle: 'الاستهلاك والتكلفة',
    leader: '👔 المدير التنفيذي', makeLeader: 'تعيين كمدير تنفيذي', edit: 'تعديل', del: 'حذف'
  },
  en: {
    brandTitle: 'Khusm AI Corporation', brandSub: 'Virtual HQ • Single SQLite DB',
    navOverview: 'Headquarters 3D', navAgents: 'Employees', navEmployees: 'Employee directory', navMemory: 'Corporate Memory',
    navKanban: 'Tasks', navApprovals: 'Approvals', navSettings: 'Settings', navLogs: 'Logs & Usage',
    theme: 'Theme', refresh: 'Refresh', office2d: 'Virtual headquarters 3D',
    chatTitle: 'Chat with CEO (unified memory)', verifyLabel: 'Cross-Verify', send: 'Send',
    agentsTitle: 'Employee management', addAgent: 'Add employee', memoryTitle: 'Unified Memory Vault (FTS5)',
    saluteAll: 'Morning team greeting',
    exportDb: 'Export Single DB JSON', save: 'Save', kanbanTitle: 'Attention Board (Kanban)',
    add: 'Add', approvalsTitle: 'Approvals Queue (Telegram + Web)',
    logsTitle: 'Live Logs', usageTitle: 'Usage & Cost',
    leader: '👔 CEO', makeLeader: 'Set as CEO', edit: 'Edit', del: 'Delete'
  }
};

function esc(s) {
  return String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

async function api(path, method = 'GET', body = null) {
  const base = (window.API_BASE || '').replace(/\/$/, '');
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

// Navigation
document.querySelectorAll('.nav-btn').forEach(btn => {
  btn.onclick = () => {
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById('view-' + btn.dataset.view).classList.add('active');
  };
});

function toggleTheme() {
  const html = document.documentElement;
  html.dataset.theme = html.dataset.theme === 'dark' ? 'light' : 'dark';
}

function toggleLang() {
  lang = lang === 'ar' ? 'en' : 'ar';
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  document.querySelectorAll('[data-i18n]').forEach(el => {
    const k = el.dataset.i18n;
    if (I18N[lang][k]) el.textContent = I18N[lang][k];
  });
  loadAll();
}

async function loadProviders() {
  providers = await api('/api/providers');
  const opts = providers.map(p => `<option value="${esc(p.id)}">${esc(p.name)} (${esc(p.default_model || 'custom')})</option>`).join('');
  document.getElementById('f-provider').innerHTML = opts;
  document.getElementById('f-fb-provider').innerHTML = '<option value="">— None —</option>' + opts;
}

async function loadStats() {
  const s = await api('/api/db/stats');
  document.getElementById('topDbStats').textContent = `🗄️ ${s.agents}A · ${s.memories}M · ${s.tasks}T`;
  document.getElementById('dbSizeLabel').textContent = `${(s.db_size_bytes / 1024).toFixed(1)} KB · ${s.logs} logs`;
  const badge = document.getElementById('navPendingBadge');
  badge.style.display = s.pending_approvals > 0 ? 'inline-block' : 'none';
  badge.textContent = s.pending_approvals;

  document.getElementById('kpiGrid').innerHTML = `
    <div class="kpi"><div class="label">👥 Employees</div><div class="val">${s.agents}</div><div class="sub">CEO + ${Math.max(0, s.agents - 1)} team members</div></div>
    <div class="kpi"><div class="label">🧠 Unified Memory</div><div class="val">${s.memories}</div><div class="sub">FTS5 Searchable</div></div>
    <div class="kpi"><div class="label">📋 Tasks</div><div class="val">${s.tasks}</div><div class="sub">Attention Board</div></div>
    <div class="kpi"><div class="label">✅ Pending Approvals</div><div class="val" style="color:${s.pending_approvals ? 'var(--amber)' : 'var(--green)'}">${s.pending_approvals}</div><div class="sub">Total: ${s.approvals}</div></div>
    <div class="kpi"><div class="label">⚡ Tokens / Est. Cost</div><div class="val">${s.total_tokens}</div><div class="sub">$${Number(s.total_cost_usd).toFixed(4)} (${s.usage_calls} calls)</div></div>
  `;
}

async function loadCommander() {
  const c = await api('/api/commander');
  document.getElementById('commanderName').textContent = c.name || 'Elmistro';
  document.getElementById('commanderTitle').textContent = c.title || 'Chief Executive Officer';
  const box = document.getElementById('commanderAvatarBox');
  if (c.avatar_url) {
    box.innerHTML = `<img src="${esc(c.avatar_url)}?t=${Date.now()}" style="width:100%;height:100%;object-fit:cover">`;
    if (c.avatar_url) scene3D().setCommanderAvatar(c.avatar_url);
  }
}

async function uploadCommanderPhoto(input) {
  const file = input.files && input.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async () => {
    await api('/api/commander/avatar', 'POST', { data_url: reader.result });
    await loadCommander();
    scene3D().triggerGreeting(null, 'Welcome to Khusm AI Corporation 👋');
  };
  reader.readAsDataURL(file);
}

async function loadHalls() {
  halls = await api('/api/halls');
  const tabs = document.getElementById('hallTabs');
  if (tabs) {
    const allBtn = `<button class="btn ${activeHallId === 'all' ? '' : 'ghost'}" onclick="selectHall('all')">🌐 كل المقر (${agents.length})</button>`;
    const hBtns = halls.map(h => `
      <button class="btn ${String(activeHallId) === String(h.id) ? '' : 'ghost'}"
              style="${String(activeHallId) === String(h.id) ? `background:${h.accent_color};color:#052e16` : ''}"
              onclick="selectHall(${h.id})">${esc(h.icon)} ${esc(lang === 'ar' ? (h.name_ar || h.name) : h.name)} (${h.employee_count ?? h.soldier_count ?? 0})</button>
    `).join('');
    tabs.innerHTML = allBtn + hBtns;
  }
  const fHall = document.getElementById('f-hall');
  if (fHall) {
    fHall.innerHTML = halls.map(h => `<option value="${h.id}">${esc(h.icon)} ${esc(h.name_ar || h.name)}</option>`).join('');
  }
}

function selectHall(id) {
  activeHallId = id;
  const h = halls.find(x => String(x.id) === String(id));
  {
    scene3D().setHallTheme(h ? h.accent_color : '#087F70');
    syncHeadquarters3D();
  }
  loadHalls();
}

async function addHallPrompt() {
  const name = prompt('اسم القاعة الجديدة (مثلاً: Security Hall / قاعة الأمن السيبراني):');
  if (!name || !name.trim()) return;
  await api('/api/halls', 'POST', { name: name.trim(), name_ar: name.trim(), icon: '🏛️', accent_color: '#38bdf8' });
  await loadHalls();
}

async function enrichAgentsFor3D(list) {
  if (!list.length) return list;
  const [tasks, officeTime] = await Promise.all([
    api('/api/tasks').catch(() => []),
    api('/api/office-time').catch(() => ({ is_work_hours: true })),
  ]);
  const hallById = Object.fromEntries((halls.length ? halls : await api('/api/halls').catch(() => [])).map(h => [h.id, h]));
  return list.map(a => {
    const hall = hallById[a.hall_id];
    const activeTask = tasks.find(t => t.assignee_agent_id === a.id && isActiveTaskStatus(t.status));
    const onTask = !!activeTask;
    const simulatedShift = a.employee_type === 'simulated' && officeTime.is_work_hours;
    const forceWork = a.is_leader || a.status === 'working' || onTask || simulatedShift;
    return {
      ...a,
      hall_name: hall?.name || a.hall_name || '',
      current_task: activeTask?.title || a.current_task || '',
      status: forceWork ? 'working' : a.status,
      _force_work: forceWork,
    };
  });
}

async function syncHeadquarters3D() {
  const base = activeHallId === 'all' ? agents : agents.filter(a => String(a.hall_id) === String(activeHallId));
  const enriched = await enrichAgentsFor3D(base);
  scene3D().syncEmployees(enriched);
}

async function loadAgents() {
  agents = await api('/api/agents');
  const leader = agents.find(a => a.is_leader);
  document.getElementById('topLeader').textContent = leader ? `⭐ ${leader.job_title || leader.rank || ''} ${leader.name}` : '⭐ —';
  document.getElementById('officeSubtitle').textContent = `${agents.length} employees · walk-in from reception during work hours`;

  await syncHeadquarters3D();

  const tgBotAgent = document.getElementById('tg-bot-agent');
  if (tgBotAgent) {
    tgBotAgent.innerHTML = '<option value="">ربط بموظف (اختياري)</option>' + agents.map(a => `<option value="${a.id}">${esc(a.job_title || a.rank || '')} ${esc(a.name)}</option>`).join('');
  }

  // Group-feed send box agent dropdown
  const gfAgent = document.getElementById('gf-agent');
  if (gfAgent) {
    gfAgent.innerHTML = agents.map(a => `<option value="${a.id}">${esc(a.job_title || a.rank || '')} ${esc(a.name)}</option>`).join('');
  }

  // Agents Roster
  document.getElementById('agentsList').innerHTML = agents.map(a => `
    <div class="agent-card ${a.is_leader ? 'leader' : ''}">
      <div class="row" style="justify-content:space-between">
        <div>
          <b>${esc(a.name)}</b> ${a.is_leader ? `<span class="chip" style="background:var(--amber);color:#451a03">${I18N[lang].leader}</span>` : ''}
          <div class="muted">${esc(a.role)}</div>
          <div class="muted">📡 Telegram Bot: ${a.telegram_bot_token_set ? '✅ مربوط وشغال' : '⚪ غير مربوط'}${a.api_key_set ? ` · API: ${esc(a.provider)}/${esc(a.model)} ✅` : ''}</div>
        </div>
        <div class="row">
          ${a.is_leader ? '' : `<button class="btn amber" onclick="makeLeader(${a.id})">${I18N[lang].makeLeader}</button>`}
          <button class="btn ghost" onclick="openAgentModal(${a.id})">${I18N[lang].edit}</button>
          ${a.is_leader ? '' : `<button class="btn danger" onclick="delAgent(${a.id})">${I18N[lang].del}</button>`}
        </div>
      </div>
    </div>
  `).join('');

  // Populate task assignee dropdown
  const sel = document.getElementById('t-assignee');
  sel.innerHTML = '<option value="">Unassigned</option>' + agents.map(a => `<option value="${a.id}">${esc(a.name)}</option>`).join('');
}

// Bot status chip for linked employee bots (integrations disabled in demo mode).
// Only a failed token (running:false) shows as stopped.
function botStatusChip(b) {
  if (!b) return '⚪ بدون بوت';
  if (b.managed_by_leader) return b.running ? '🟢 تحت قيادة الريس' : '🔴 واقف';
  return b.running ? '🟢 شغال' : '🔴 واقف';
}

// Unified Employees view: every agent + its live bot + current task + last Telegram activity
async function loadEmployees() {
  const el = document.getElementById('employeesList');
  const unlinkedEl = document.getElementById('unlinkedBotsList');
  if (!el) return;
  try {
    const [agts, bots, tasks, tgLogs] = await Promise.all([
      api('/api/agents'),
      api('/api/bots/status').catch(() => []),
      api('/api/tasks').catch(() => []),
      api('/api/logs?limit=100&channel=telegram').catch(() => [])
    ]);
    const botByAgent = {};
    const unlinked = [];
    bots.forEach(b => {
      if (b.agent_id != null && agts.some(a => a.id === b.agent_id)) botByAgent[b.agent_id] = b;
      else unlinked.push(b);
    });
    el.innerHTML = agts.map(a => {
      const b = botByAgent[a.id];
      const current = tasks.filter(t => t.assignee_agent_id === a.id && isActiveTaskStatus(t.status))
        .sort((x, y) => y.id - x.id)[0];
      const lastLog = tgLogs.filter(l => l.agent_id === a.id).slice(-1)[0];
      return `
        <div class="agent-card ${a.is_leader ? 'leader' : ''}">
          <div class="row" style="justify-content:space-between">
            <div>
              <b>${esc(a.job_title || a.rank || '')} ${esc(a.name)}</b>
              ${a.is_leader ? `<span class="chip" style="background:var(--amber);color:#451a03">${I18N[lang].leader}</span>` : ''}
              <span class="chip">${a.status === 'working' ? '🟢 شغال' : '⚪ فاضي'}</span>
              <div class="muted">${esc(a.role || '')}</div>
              <div class="muted">🤖 ${b ? `@${esc(b.username || '—')} ${botStatusChip(b)}${b.polling !== false ? ` · آخر فحص قبل ${b.last_poll_age_s < 0 ? '—' : b.last_poll_age_s + 'ث'}` : ''}` : '⚪ بدون بوت'}</div>
              <div class="muted">📌 التاسك الحالية: ${current ? esc(current.title) + ` (${esc(current.status)})` : '—'}</div>
              <div class="muted">💬 آخر نشاط تليجرام: ${lastLog ? esc(lastLog.content.slice(0, 120)) : '—'}</div>
            </div>
            <div class="row">
              <button class="btn ghost" onclick="openAgentModal(${a.id})">${I18N[lang].edit}</button>
            </div>
          </div>
        </div>
      `;
    }).join('') || '<div class="muted">لا يوجد موظفون بعد.</div>';
    if (unlinkedEl) {
      unlinkedEl.innerHTML = unlinked.map(b => `
        <div class="mem-item">
          <div>
            <b>🤖 ${b.username ? '@' + esc(b.username) : esc(b.agent_name || 'Bot')}</b>
            <span class="chip">${botStatusChip(b)}</span>
            <div class="muted">${esc(b.mask || '')}</div>
          </div>
        </div>
      `).join('') || '<div class="muted">كل البوتات مربوطة بموظفين.</div>';
    }
  } catch (e) {
    el.innerHTML = '<div class="muted">تعذّر تحميل الموظفين.</div>';
  }
}

function openAgentModal(id = null) {
  const modal = document.getElementById('agentModal');
  const a = id ? agents.find(x => x.id === id) : null;
  document.getElementById('a-id').value = a ? a.id : '';
  document.getElementById('modalTitle').textContent = a ? `✏️ ${a.name}` : `➕ ${I18N[lang].addAgent}`;
  document.getElementById('f-name').value = a ? a.name : '';
  document.getElementById('f-rank').value = a ? (a.rank || 'Specialist') : 'Specialist';
  if (document.getElementById('f-job-title')) document.getElementById('f-job-title').value = a ? (a.job_title || '') : '';
  if (document.getElementById('f-employee-type')) document.getElementById('f-employee-type').value = a ? (a.employee_type || 'simulated') : 'simulated';
  document.getElementById('f-role').value = a ? a.role : '';
  if (document.getElementById('f-hall')) document.getElementById('f-hall').value = a && a.hall_id ? a.hall_id : (halls[0]?.id || '');
  document.getElementById('f-provider').value = a ? (a.provider || 'telegram') : 'telegram';
  document.getElementById('f-model').value = a ? (a.model || '') : '';
  document.getElementById('f-fb-provider').value = a ? (a.fallback_provider || '') : '';
  document.getElementById('f-fb-model').value = a ? (a.fallback_model || '') : '';
  document.getElementById('f-baseurl').value = a ? (a.custom_base_url || '') : '';
  document.getElementById('f-key').value = a && a.api_key_set ? '***' : '';
  document.getElementById('f-tg').value = a && a.telegram_bot_token_set ? '***' : '';
  document.getElementById('f-prompt').value = a ? (a.system_prompt || '') : '';
  modal.classList.add('open');
}

function closeAgentModal() {
  document.getElementById('agentModal').classList.remove('open');
}

async function saveAgent() {
  const id = document.getElementById('a-id').value;
  const payload = {
    name: document.getElementById('f-name').value.trim(),
    rank: document.getElementById('f-rank').value,
    job_title: document.getElementById('f-job-title')?.value.trim() || '',
    employee_type: document.getElementById('f-employee-type')?.value || 'simulated',
    hall_id: document.getElementById('f-hall')?.value ? Number(document.getElementById('f-hall').value) : null,
    role: document.getElementById('f-role').value.trim() || 'assistant',
    provider: document.getElementById('f-provider').value || 'telegram',
    model: document.getElementById('f-model').value.trim(),
    fallback_provider: document.getElementById('f-fb-provider').value,
    fallback_model: document.getElementById('f-fb-model').value.trim(),
    custom_base_url: document.getElementById('f-baseurl').value.trim(),
    api_key: document.getElementById('f-key').value,
    telegram_bot_token: document.getElementById('f-tg').value,
    system_prompt: document.getElementById('f-prompt').value
  };
  if (!payload.name) return alert('Name is required');
  if (id) await api(`/api/agents/${id}`, 'PUT', payload);
  else await api('/api/agents', 'POST', payload);
  closeAgentModal();
  loadAll();
}

async function makeLeader(id) { await api(`/api/agents/${id}/make-leader`, 'POST'); loadAll(); }
async function delAgent(id) { if (!confirm('Remove this employee?')) return; await api(`/api/agents/${id}`, 'DELETE'); loadAll(); }

// Unified Memory
async function loadMemory() {
  const q = encodeURIComponent(document.getElementById('memSearch').value.trim());
  const scope = document.getElementById('memScopeFilter').value;
  const qs = `?q=${q}${scope ? `&scope=${scope}` : ''}`;
  const items = await api('/api/memory' + qs);
  document.getElementById('memoryList').innerHTML = items.map(m => `
    <div class="mem-item">
      <div>
        <div class="row" style="margin-bottom:4px">
          <span class="chip ${esc(m.scope)}">${esc(m.scope)}</span>
          <span class="muted">${esc(m.category)}</span>
          ${m.agent_name ? `<span class="muted">· ${esc(m.agent_name)}</span>` : ''}
          ${m.tags ? `<span class="muted">· #${esc(m.tags)}</span>` : ''}
        </div>
        <div>${esc(m.content)}</div>
      </div>
      <button class="btn danger" onclick="delMemory(${m.id})">✕</button>
    </div>
  `).join('') || '<div class="muted">No memories found.</div>';
}

async function addMemoryItem() {
  const content = document.getElementById('m-content').value.trim();
  if (!content) return;
  await api('/api/memory', 'POST', {
    content,
    scope: document.getElementById('m-scope').value,
    tags: document.getElementById('m-tags').value.trim(),
    category: 'manual',
    importance: 3
  });
  document.getElementById('m-content').value = '';
  document.getElementById('m-tags').value = '';
  loadMemory();
  loadStats();
}

async function delMemory(id) { await api(`/api/memory/${id}`, 'DELETE'); loadMemory(); loadStats(); }

async function exportSingleDb() {
  const snap = await api('/api/db/export');
  const blob = new Blob([JSON.stringify(snap, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'unified-agent-office-db.json';
  a.click();
}

const TASK_COLUMNS = [
  ['backlog', 'Backlog'],
  ['new', 'New'],
  ['in_progress', 'In Progress'],
  ['waiting_for_review', 'Review'],
  ['blocked', 'Blocked'],
  ['completed', 'Completed'],
  ['cancelled', 'Cancelled'],
];

function isActiveTaskStatus(s) {
  return ['in_progress', 'working', 'new'].includes(s);
}

// Kanban
async function loadTasks() {
  if (!agents.length) { try { agents = await api('/api/agents'); } catch (e) {} }
  const ts = await api('/api/tasks');
  const cols = Object.fromEntries(TASK_COLUMNS.map(([k]) => [k, []]));
  ts.forEach(t => {
    const k = cols[t.status] ? t.status : (t.status === 'working' ? 'in_progress' : t.status === 'waiting' ? 'backlog' : 'backlog');
    (cols[k] || cols.backlog).push(t);
  });
  document.getElementById('kanbanBoard').innerHTML = TASK_COLUMNS.map(([k, label]) => {
    const list = cols[k] || [];
    return `
    <div class="k-col">
      <h3>${label} (${list.length})</h3>
      ${list.map(t => `
        <div class="k-task">
          <b>${esc(t.title)}</b>
          ${t.project ? `<div class="muted">📁 ${esc(t.project)}</div>` : ''}
          ${t.department ? `<div class="muted">🏢 ${esc(t.department)}</div>` : ''}
          ${t.priority ? `<span class="chip">${esc(t.priority)}</span>` : ''}
          ${t.assignee_name ? `<div class="muted">👤 ${esc(t.assignee_name)}</div>` : ''}
          ${t.description ? `<div class="muted">${esc(t.description)}</div>` : ''}
          ${t.result ? `<div class="muted" style="margin-top:6px;white-space:pre-wrap">✅ ${esc(t.result.slice(0, 400))}${t.result.length > 400 ? '…' : ''}</div>` : ''}
          <div class="row" style="margin-top:8px;flex-wrap:wrap">
            ${k !== 'in_progress' ? `<button class="btn ghost" onclick="setTask(${t.id},'in_progress')">Start</button>` : ''}
            ${k !== 'completed' ? `<button class="btn ok" onclick="setTask(${t.id},'completed')">Complete</button>` : ''}
            ${k !== 'blocked' ? `<button class="btn amber" onclick="setTask(${t.id},'blocked')">Block</button>` : ''}
            <button class="btn danger" onclick="deleteTask(${t.id})">✕</button>
          </div>
          <div class="row" style="margin-top:6px">
            <select onchange="handoverTask(${t.id}, this.value)" style="flex:1">
              <option value="">Handover to…</option>
              ${agents.map(a => `<option value="${a.id}">${esc(a.name)}</option>`).join('')}
            </select>
          </div>
        </div>
      `).join('')}
    </div>`;
  }).join('');
}

async function handoverTask(taskId, toAgentId) {
  if (!toAgentId) return;
  const out = prompt('Delivered output (optional):', '') || '';
  const next = prompt('Next required action (optional):', '') || '';
  await api(`/api/tasks/${taskId}/handover`, 'POST', {
    to_agent_id: Number(toAgentId),
    delivered_output: out,
    next_action: next,
  });
  loadTasks();
}

async function addTask() {
  const title = document.getElementById('t-title').value.trim();
  if (!title) return;
  const assignee = document.getElementById('t-assignee').value;
  await api('/api/tasks', 'POST', {
    title,
    assignee_agent_id: assignee ? Number(assignee) : null,
    project: document.getElementById('t-project')?.value.trim() || '',
    department: document.getElementById('t-department')?.value.trim() || '',
    priority: document.getElementById('t-priority')?.value || 'normal',
    status: 'new',
  });
  document.getElementById('t-title').value = '';
  scene3D().triggerGreeting(assignee ? [Number(assignee)] : null, 'Task received ✓');
  loadTasks();
  loadStats();
  loadAgents();
}

async function setTask(id, status) {
  await api(`/api/tasks/${id}`, 'PATCH', { status });
  loadTasks();
  loadAgents();
}

async function dispatchTask(id) {
  try {
    await api(`/api/tasks/${id}/dispatch`, 'POST');
    alert('📤 تم إرسال المهمة للجروب — بيتنفذ دلوقتي، والنتيجة هتظهر هنا وفي الجروب.');
  } catch (e) {
    alert('❌ فشل الإرسال: ' + (e.message || e));
  }
  loadTasks();
}

async function deleteTask(id) { if (!confirm('Delete task?')) return; await api(`/api/tasks/${id}`, 'DELETE'); loadTasks(); loadStats(); }

async function reassignTask(id, agentId) {
  if (!agentId) return;
  await api(`/api/tasks/${id}`, 'PATCH', { assignee_agent_id: Number(agentId) });
  loadTasks();
}

// Approvals
async function loadApprovals() {
  const list = await api('/api/approvals');
  document.getElementById('approvalsList').innerHTML = list.map(a => `
    <div class="mem-item">
      <div>
        <b>${esc(a.title)}</b>
        <span class="chip" style="margin-inline-start:6px">${esc(a.status)}</span>
        ${a.description ? `<div class="muted">${esc(a.description)}</div>` : ''}
      </div>
      <div class="row">
        ${a.status === 'pending' ? `<button class="btn ok" onclick="decide(${a.id},'approve')">✅ Approve</button><button class="btn danger" onclick="decide(${a.id},'reject')">❌ Reject</button>` : ''}
      </div>
    </div>
  `).join('') || '<div class="muted">No approvals yet.</div>';
}

async function addApproval() {
  const title = document.getElementById('a-title').value.trim();
  if (!title) return;
  await api('/api/approvals', 'POST', { title });
  document.getElementById('a-title').value = '';
  loadApprovals();
  loadStats();
}

async function decide(id, action) {
  await api(`/api/approvals/${id}/${action}`, 'POST');
  if (action === 'approve') scene3D().triggerGreeting(null, 'Approval recorded ✓');
  loadApprovals(); loadStats();
}

// Chat, Logs, Usage
async function sendChat() {
  const inp = document.getElementById('chatInput');
  const message = inp.value.trim();
  if (!message) return;
  inp.value = '';
  const verify = document.getElementById('verifyToggle').checked;
  const box = document.getElementById('chatLog');
  box.innerHTML += `<div class="msg user"><b>You:</b> ${esc(message)}</div>`;
  const r = await api('/api/chat', 'POST', { message, verify });
  scene3D().triggerGreeting(r.salute_agents || null, 'Acknowledged ✓');
  let extra = '';
  if (r.failover_used) extra += `\n⚠️ Quota Relay used (${r.provider}/${r.model})`;
  if (r.handoffs && r.handoffs.length) extra += r.handoffs.map(h => `\n↪️ [${h.agent}]: ${h.reply}`).join('');
  if (r.verification) extra += `\n🔍 [Review by ${r.verification.reviewer}]: ${r.verification.notes}`;
  box.innerHTML += `<div class="msg assistant"><b>${esc(r.agent.name)} (${esc(r.provider)}/${esc(r.model)}):</b> ${esc(r.reply + extra)}</div>`;
  box.scrollTop = box.scrollHeight;
  loadAll();
}

async function loadLogs() {
  const ch = document.getElementById('logChannel').value;
  const ls = await api(`/api/logs?limit=80&channel=${ch}`);
  document.getElementById('logsList').innerHTML = ls.map(l => `
    <div class="msg ${esc(l.role)}"><b>[${esc(l.channel)}] ${esc(l.agent_name || l.role)}:</b> ${esc(l.content)}</div>
  `).join('');
  const chat = ls.filter(l => l.channel === 'dashboard' && l.role !== 'system').slice(-12);
  document.getElementById('chatLog').innerHTML = chat.map(l => `
    <div class="msg ${esc(l.role)}"><b>${esc(l.agent_name || l.role)}:</b> ${esc(l.content)}</div>
  `).join('');
}

async function loadUsage() {
  const u = await api('/api/usage');
  document.getElementById('usageTable').innerHTML = u.map(x => `
    <tr><td>${esc(x.agent || '?')}</td><td>${esc(x.provider)} / ${esc(x.model)}</td><td>${x.calls}</td><td>${x.tokens}</td><td>$${Number(x.cost_usd || 0).toFixed(5)}</td></tr>
  `).join('') || '<tr><td colspan="5" class="muted">No usage yet.</td></tr>';
}

// Telegram Hub & Tool Connections
async function loadTgHub() {
  const [accs, bots] = await Promise.all([api('/api/telegram-hub/accounts'), api('/api/telegram-hub/bots')]);
  const accEl = document.getElementById('tgAccountsList');
  if (accEl) {
    accEl.innerHTML = accs.map(a => `
      <div class="mem-item">
        <div><b>${esc(a.label)}</b> <span class="chip">${esc(a.status)}</span><div class="muted">${esc(a.phone)}</div></div>
        <button class="btn danger" onclick="delTgAccount(${a.id})">✕</button>
      </div>
    `).join('') || '<div class="muted">لا توجد حسابات مربوطة بعد.</div>';
  }
  const botEl = document.getElementById('tgBotsList');
  if (botEl) {
    botEl.innerHTML = bots.map(b => `
      <div class="mem-item">
        <div>
          <b>🤖 ${esc(b.name)}</b> <span class="chip">${esc(b.status)}</span>
          <div class="muted">${b.username ? '@' + esc(b.username) : ''} ${b.agent_name ? '· الموظف: ' + esc(b.agent_name) : ''} ${b.group_chat_id ? '· Group: ' + esc(b.group_chat_id) : ''}</div>
        </div>
        <div class="row">
          <button class="btn ghost" onclick="verifyTgBot(${b.id})">فحص</button>
          <button class="btn danger" onclick="delTgBot(${b.id})">✕</button>
        </div>
      </div>
    `).join('') || '<div class="muted">لا توجد بوتات مربوطة بعد.</div>';
  }
  // Live bots from Render env vars (BOT_TOKENS) — read-only, managed in Render.
  const envEl = document.getElementById('tgEnvBotsList');
  if (envEl) {
    try {
      const envBots = await api('/api/bots/status');
      envEl.innerHTML = envBots.map(b => `
        <div class="mem-item">
          <div>
            <b>🤖 ${b.username ? '@' + esc(b.username) : esc(b.agent_name || 'Bot')}</b>
            ${b.is_leader ? ' <span class="chip" style="background:var(--amber);color:#451a03">CEO</span>' : ''}
            <span class="chip">${botStatusChip(b)}</span>
            <div class="muted">${b.agent_name ? 'الموظف: ' + esc(b.agent_name) + ' · ' : ''}${esc(b.mask || '')}</div>
          </div>
        </div>
      `).join('') || '<div class="muted">لا توجد بوتات من متغيرات البيئة.</div>';
    } catch (e) {
      envEl.innerHTML = '<div class="muted">تعذّر تحميل بوتات متغيرات البيئة.</div>';
    }
  }
  loadGroupFeed();
}

async function addTgAccount() {
  const label = document.getElementById('tg-acc-label').value.trim();
  const phone = document.getElementById('tg-acc-phone').value.trim();
  if (!label || !phone) return alert('الاسم ورقم الهاتف مطلوبين');
  await api('/api/telegram-hub/accounts', 'POST', { label, phone });
  document.getElementById('tg-acc-label').value = '';
  document.getElementById('tg-acc-phone').value = '';
  loadTgHub();
}
async function delTgAccount(id) { await api(`/api/telegram-hub/accounts/${id}`, 'DELETE'); loadTgHub(); }

async function addTgBot() {
  const name = document.getElementById('tg-bot-name').value.trim();
  const encrypted_token = document.getElementById('tg-bot-token').value.trim();
  const agent_id = document.getElementById('tg-bot-agent').value ? Number(document.getElementById('tg-bot-agent').value) : null;
  const group_chat_id = document.getElementById('tg-bot-group').value.trim();
  if (!name || !encrypted_token) return alert('اسم البوت والتوكن مطلوبين');
  await api('/api/telegram-hub/bots', 'POST', { name, encrypted_token, agent_id, group_chat_id });
  document.getElementById('tg-bot-name').value = '';
  document.getElementById('tg-bot-token').value = '';
  loadAll();
}
async function verifyTgBot(id) {
  const r = await api(`/api/telegram-hub/bots/${id}/verify`, 'POST');
  alert(r.ok ? `✅ تم التحقق: @${r.username}` : `❌ فشل: ${r.error}`);
  loadTgHub();
}
async function delTgBot(id) { await api(`/api/telegram-hub/bots/${id}`, 'DELETE'); loadTgHub(); }

// Group feed (telegram_messages) + send box
async function loadGroupFeed() {
  const el = document.getElementById('groupFeedList');
  if (!el) return;
  try {
    const msgs = await api('/api/telegram-hub/messages?limit=50');
    el.innerHTML = msgs.map(m => `
      <div class="msg ${m.direction === 'IN' ? 'user' : 'assistant'}">
        <b>${m.direction === 'IN' ? '📥 ' + esc(m.sender_name || 'القائد') : '🤖 ' + esc(m.bot_username ? '@' + m.bot_username : (m.agent_name || 'بوت'))}:</b>
        ${esc(m.text)}
        <div class="muted" style="font-size:11px">${esc(m.created_at || '')}</div>
      </div>
    `).join('') || '<div class="muted">لا توجد رسائل في الجروب بعد.</div>';
    el.scrollTop = el.scrollHeight;
  } catch (e) {
    el.innerHTML = '<div class="muted">تعذّر تحميل سجل الجروب.</div>';
  }
}

async function sendGroupMessage() {
  const agentId = document.getElementById('gf-agent').value;
  const inp = document.getElementById('gf-text');
  const text = inp.value.trim();
  if (!agentId || !text) return alert('اختار الموظف واكتب الرسالة');
  try {
    await api('/api/telegram-hub/send', 'POST', { agent_id: Number(agentId), text });
    inp.value = '';
    loadGroupFeed();
  } catch (e) {
    alert('❌ فشل الإرسال: ' + (e.message || e));
  }
}

async function loadConnections() {
  const list = await api('/api/connections');
  const el = document.getElementById('connectionsList');
  if (!el) return;
  el.innerHTML = list.map(c => `
    <div class="mem-item">
      <div>
        <b>🔐 ${esc(c.name)}</b> <span class="chip">${esc(c.tool_id)}</span> <span class="chip global">${esc(c.status)}</span>
        <div class="muted">${c.base_url ? esc(c.base_url) + ' · ' : ''}Secret: ${c.secret_value_set ? '*** ✅' : '—'}</div>
      </div>
      <div class="row">
        <button class="btn ghost" onclick="verifyConn(${c.id})">فحص الاتصال</button>
        <button class="btn danger" onclick="delConn(${c.id})">✕</button>
      </div>
    </div>
  `).join('') || '<div class="muted">لا توجد أدوات مربوطة بعد — أضف أي API أو أداة من الأعلى.</div>';
}

async function addConnection() {
  const tool_id = document.getElementById('conn-tool').value;
  const name = document.getElementById('conn-name').value.trim() || tool_id;
  const secret_value = document.getElementById('conn-secret').value.trim();
  const base_url = document.getElementById('conn-url').value.trim();
  await api('/api/connections', 'POST', { tool_id, name, secret_value, base_url });
  document.getElementById('conn-name').value = '';
  document.getElementById('conn-secret').value = '';
  document.getElementById('conn-url').value = '';
  loadConnections();
}
async function verifyConn(id) {
  const r = await api(`/api/connections/${id}/verify`, 'POST');
  alert(r.ok ? `✅ الاتصال شغال (${r.detail || r.username || 'OK'})` : `❌ فشل: ${r.error || r.detail}`);
  loadConnections();
}
async function delConn(id) { await api(`/api/connections/${id}`, 'DELETE'); loadConnections(); }

const DEMO_HALLS = [
  { id: 1, name: 'Executive Office', name_ar: 'مكتب الرئيس التنفيذي', icon: '👔', accent_color: '#087F70', employee_count: 2 },
  { id: 2, name: 'Claims', name_ar: 'المطالبات', icon: '📋', accent_color: '#087F70', employee_count: 2 },
  { id: 3, name: 'Medical Approvals', name_ar: 'الموافقات الطبية', icon: '🏥', accent_color: '#10B981', employee_count: 2 },
  { id: 4, name: 'Call Center', name_ar: 'مركز الاتصال', icon: '📞', accent_color: '#06b6d4', employee_count: 2 },
  { id: 5, name: 'Software Engineering', name_ar: 'هندسة البرمجيات', icon: '💻', accent_color: '#22c55e', employee_count: 3 },
  { id: 6, name: 'Medicard', name_ar: 'ميديكارد', icon: '💳', accent_color: '#ec4899', employee_count: 2 },
];

const DEMO_EMPLOYEES = [
  { id: 1, name: 'Elmistro', job_title: 'CEO', rank: 'CEO', role: 'Executive leadership', is_leader: true, hall_id: 1, status: 'working', employee_type: 'human' },
  { id: 2, name: 'Layla Farouk', job_title: 'Chief of Staff', rank: 'Director', role: 'Executive operations', is_leader: false, hall_id: 1, status: 'working', employee_type: 'simulated' },
  { id: 3, name: 'Sara Hassan', job_title: 'Claims Manager', rank: 'Manager', role: 'Claims processing', is_leader: false, hall_id: 2, status: 'working', employee_type: 'simulated' },
  { id: 4, name: 'Karim Adel', job_title: 'Claims Analyst', rank: 'Analyst', role: 'Claims review', is_leader: false, hall_id: 2, status: 'idle', employee_type: 'simulated' },
  { id: 5, name: 'Dr. Nour Amin', job_title: 'Medical Director', rank: 'Director', role: 'Medical approvals', is_leader: false, hall_id: 3, status: 'working', employee_type: 'simulated' },
  { id: 6, name: 'Hana Soliman', job_title: 'Authorization Specialist', rank: 'Specialist', role: 'Prior auth', is_leader: false, hall_id: 3, status: 'working', employee_type: 'simulated' },
  { id: 7, name: 'Youssef Magdy', job_title: 'Call Center Lead', rank: 'Lead', role: 'Inbound support', is_leader: false, hall_id: 4, status: 'working', employee_type: 'simulated' },
  { id: 8, name: 'Mariam Tarek', job_title: 'Customer Agent', rank: 'Agent', role: 'Phone support', is_leader: false, hall_id: 4, status: 'idle', employee_type: 'simulated' },
  { id: 9, name: 'Omar Nabil', job_title: 'Senior Software Engineer', rank: 'Engineer', role: 'Platform engineering', is_leader: false, hall_id: 5, status: 'working', employee_type: 'simulated' },
  { id: 10, name: 'Dina Mostafa', job_title: 'QA Engineer', rank: 'Engineer', role: 'Quality assurance', is_leader: false, hall_id: 5, status: 'working', employee_type: 'simulated' },
  { id: 11, name: 'Tamer Fouad', job_title: '3D Experience Lead', rank: 'Lead', role: 'Virtual HQ visuals', is_leader: false, hall_id: 5, status: 'working', employee_type: 'simulated' },
  { id: 12, name: 'Rana Khalil', job_title: 'Medicard Program Manager', rank: 'Manager', role: 'Medicard operations', is_leader: false, hall_id: 6, status: 'working', employee_type: 'simulated' },
];

function bootLive3DShowcase() {
  halls = DEMO_HALLS;
  agents = DEMO_EMPLOYEES;
  document.getElementById('topLeader').textContent = '👔 Elmistro (Showcase)';
  document.getElementById('topDbStats').textContent = '🏢 12 Employees · 6 Departments · 3D HQ';
  document.getElementById('officeSubtitle').textContent = 'Demo headquarters — backend offline, local 3D preview only';
  const tabs = document.getElementById('hallTabs');
  if (tabs) {
    const allBtn = `<button class="btn ${activeHallId === 'all' ? '' : 'ghost'}" onclick="selectHall('all')">🌐 كل المقر (12)</button>`;
    tabs.innerHTML = allBtn + halls.map(h => `
      <button class="btn ${String(activeHallId) === String(h.id) ? '' : 'ghost'}"
              style="${String(activeHallId) === String(h.id) ? `background:${h.accent_color};color:#052e16` : ''}"
              onclick="selectHall(${h.id})">${h.icon} ${h.name_ar} (${h.employee_count ?? 0})</button>
    `).join('');
  }
  syncHeadquarters3D();
  scene3D().syncEmployees(agents);
  setTimeout(() => scene3D().triggerGreeting(null, 'مرحباً بكم في Khusm AI 👋'), 1200);
}

async function loadAppConfig() {
  try {
    appConfig = await api('/api/app-config');
    const pill = document.getElementById('demoModePill');
    if (pill) {
      pill.textContent = appConfig.demo_mode ? '● DEMO MODE' : '● LIVE';
      pill.title = appConfig.integrations_enabled ? 'Integrations enabled' : 'Integrations disabled';
    }
  } catch (_) { /* offline showcase */ }
}

async function loadSkills() {
  const list = await api('/api/skills');
  const el = document.getElementById('skillsList');
  if (!el) return;
  el.innerHTML = list.map(s => `
    <div class="mem-item">
      <div>
        <b>⚡ ${esc(s.name)}</b> <span class="chip">${esc(s.category)}</span> <span class="muted">· used: ${s.usage_count}</span>
        <div class="muted">Triggers: ${esc(s.triggers)}</div>
        <div style="margin-top:4px;white-space:pre-wrap;font-size:12px">${esc(s.instructions)}</div>
      </div>
      <div class="row">
        <button class="btn ${s.enabled ? 'ok' : 'ghost'}" onclick="toggleSkill(${s.id}, ${!s.enabled})">${s.enabled ? 'مفعّلة' : 'موقوفة'}</button>
        <button class="btn danger" onclick="delSkill(${s.id})">✕</button>
      </div>
    </div>
  `).join('') || '<div class="muted">لا توجد مهارات بعد.</div>';
}

async function addSkillItem() {
  const name = document.getElementById('sk-name').value.trim();
  const instructions = document.getElementById('sk-inst').value.trim();
  const triggers = document.getElementById('sk-triggers').value.trim();
  const category = document.getElementById('sk-cat').value.trim() || 'general';
  if (!name || !instructions) return alert('الاسم وخطوات التنفيذ مطلوبين');
  await api('/api/skills', 'POST', { name, instructions, triggers, category });
  document.getElementById('sk-name').value = '';
  document.getElementById('sk-inst').value = '';
  document.getElementById('sk-triggers').value = '';
  loadSkills();
}

async function toggleSkill(id, enabled) { await api(`/api/skills/${id}`, 'PUT', { enabled }); loadSkills(); }
async function delSkill(id) { await api(`/api/skills/${id}`, 'DELETE'); loadSkills(); }

let loadAllRetryTimer = null;
async function loadSettings() {
  try {
    const s = await api('/api/company-settings');
    if (document.getElementById('set-company')) document.getElementById('set-company').value = s.company_name || '';
    if (document.getElementById('set-ceo')) document.getElementById('set-ceo').value = s.ceo_name || '';
    if (document.getElementById('set-quality')) document.getElementById('set-quality').value = s.graphics_quality || 'high';
    if (document.getElementById('set-time-mode')) document.getElementById('set-time-mode').value = s.office_time_mode || 'realtime';
    if (document.getElementById('set-time-speed')) document.getElementById('set-time-speed').value = s.office_time_speed ?? 4;
    if (document.getElementById('set-time-offset')) document.getElementById('set-time-offset').value = s.office_time_offset_sec ?? 0;
    applyGraphicsQuality();
  } catch (_) {}
}

async function saveCompanySettings() {
  await api('/api/company-settings', 'PUT', {
    company_name: document.getElementById('set-company')?.value.trim(),
    ceo_name: document.getElementById('set-ceo')?.value.trim(),
    graphics_quality: document.getElementById('set-quality')?.value,
    office_time_mode: document.getElementById('set-time-mode')?.value,
    office_time_speed: Number(document.getElementById('set-time-speed')?.value || 4),
    office_time_offset_sec: Number(document.getElementById('set-time-offset')?.value || 0),
  });
  applyGraphicsQuality();
  tickOfficeClock();
  loadAppConfig();
}

function applyGraphicsQuality() {
  const q = document.getElementById('set-quality')?.value || 'high';
  scene3D().setQuality(q);
}

async function tickOfficeClock() {
  try {
    const t = await api('/api/office-time');
    const el = document.getElementById('officeClock');
    const prev = document.getElementById('set-clock-preview');
    const line = `${t.display} · ${t.mode}${t.is_work_hours ? ' · work hours' : ''}`;
    if (el) el.textContent = line;
    if (prev) prev.textContent = line;
  } catch (_) {}
}

async function openEmployeeProfile(id) {
  if (!agents.length) try { agents = await api('/api/agents'); } catch (e) {}
  const a = agents.find(x => x.id === id);
  if (!a) return;
  const tasks = await api('/api/tasks').catch(() => []);
  const mine = tasks.filter(t => t.assignee_agent_id === id).slice(0, 8);
  const drawer = document.getElementById('employeeDrawer');
  const body = document.getElementById('employeeDrawerBody');
  body.innerHTML = `
    <h2>${esc(a.name)}</h2>
    <div class="muted">${esc(a.job_title || a.rank || '')} · ${esc(a.employee_type || 'simulated')}</div>
    <p style="font-size:13px">${esc(a.role || '')}</p>
    <p><span class="chip">${a.status === 'working' ? '🟢 Active' : '⚪ Available'}</span></p>
    <h3 style="font-size:14px;margin:12px 0 6px">Assigned tasks</h3>
    ${mine.length ? mine.map(t => `<div class="mem-item"><b>${esc(t.title)}</b><div class="muted">${esc(t.status)}</div></div>`).join('') : '<div class="muted">No tasks assigned.</div>'}
    <div class="row" style="margin-top:12px">
      <button class="btn" onclick="scene3D().followEmployee(${a.id})">Follow in 3D</button>
      <button class="btn ghost" onclick="openAgentModal(${a.id})">Edit</button>
    </div>
  `;
  drawer.classList.add('open');
  drawer.setAttribute('aria-hidden', 'false');
  scene3D().followEmployee(a.id);
}

function closeEmployeeDrawer() {
  const drawer = document.getElementById('employeeDrawer');
  drawer.classList.remove('open');
  drawer.setAttribute('aria-hidden', 'true');
}

window.openEmployeeProfile = openEmployeeProfile;

const _LOADERS = [loadAppConfig, loadCommander, loadProviders, loadStats, loadAgents, loadEmployees, loadMemory, loadSkills, loadTasks, loadApprovals, loadLogs, loadUsage, loadTgHub, loadConnections, loadHalls, loadSettings];
async function loadAll(only = null) {
  // Load sections in small batches so the free Render instance never gets
  // 13 heavy requests at once (a burst can stall it past the 5s health
  // check and get the instance killed). Retry only the failed sections.
  const list = only || _LOADERS;
  let failed = [];
  for (let i = 0; i < list.length; i += 5) {
    const batch = list.slice(i, i + 5);
    const results = await Promise.allSettled(batch.map(fn => fn()));
    results.forEach((r, j) => { if (r.status === 'rejected') failed.push(batch[j]); });
    if (i + 5 < list.length) await new Promise(res => setTimeout(res, 400));
  }
  if (!only && failed.length === list.length) {
    console.warn('Backend offline — booting Khusm HQ 3D showcase');
    bootLive3DShowcase();
    return;
  }
  if (failed.length > 0 && !loadAllRetryTimer) {
    console.warn('Some sections failed to load (' + failed.length + '), retrying in 5s…');
    loadAllRetryTimer = setTimeout(() => { loadAllRetryTimer = null; loadAll(failed); }, 5000);
  }
}

loadAll();
setInterval(() => { loadStats(); loadLogs(); loadEmployees(); loadGroupFeed(); }, 30000);
setInterval(tickOfficeClock, 15000);
tickOfficeClock();
