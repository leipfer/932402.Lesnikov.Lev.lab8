if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js')
      .then((reg) => {
        console.log('[PWA] Service Worker зарегистрирован:', reg.scope);
      })
      .catch((err) => {
        console.error('[PWA] Ошибка регистрации Service Worker:', err);
      });
  });
}

let deferredInstallPrompt = null;

function updateOnlineStatus() {
  const badge = document.getElementById('networkBadge');
  const statusText = document.getElementById('networkText');
  if (!badge || !statusText) return;

  if (navigator.onLine) {
    badge.classList.remove('offline');
    statusText.textContent = 'Онлайн';
  } else {
    badge.classList.add('offline');
    statusText.textContent = 'Офлайн';
  }
}

window.addEventListener('online', updateOnlineStatus);
window.addEventListener('offline', updateOnlineStatus);

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  deferredInstallPrompt = event;
  if (elements.installBtn) {
    elements.installBtn.style.display = 'inline-flex';
  }
});

window.addEventListener('appinstalled', () => {
  console.log('[PWA] Приложение установлено');
  deferredInstallPrompt = null;
  if (elements.installBtn) {
    elements.installBtn.style.display = 'none';
  }
});

const STATUS_LABELS = Object.freeze({
  available: 'В наличии',
  in_use: 'В использовании'
});

const state = {
  activeTab: 'equipment',
  equipment: [],
  activeLoans: [],
  types: [],
  filters: {
    type: '',
    status: ''
  }
};

const elements = {
  tabEquipment: document.getElementById('tabEquipment'),
  tabLoans: document.getElementById('tabLoans'),
  installBtn: document.getElementById('installBtn'),
  panelEquipment: document.getElementById('panelEquipment'),
  panelLoans: document.getElementById('panelLoans'),
  activeLoansCount: document.getElementById('activeLoansCount'),
  statusBanner: document.getElementById('statusBanner'),
  filterType: document.getElementById('filterType'),
  filterStatus: document.getElementById('filterStatus'),
  resetFiltersBtn: document.getElementById('resetFiltersBtn'),
  addEquipmentBtn: document.getElementById('addEquipmentBtn'),
  equipmentTableBody: document.getElementById('equipmentTableBody'),
  loansTableBody: document.getElementById('loansTableBody'),
  equipmentDialog: document.getElementById('equipmentDialog'),
  equipmentDialogTitle: document.getElementById('equipmentDialogTitle'),
  equipmentForm: document.getElementById('equipmentForm'),
  equipmentIdInput: document.getElementById('equipmentIdInput'),
  equipmentNameInput: document.getElementById('equipmentNameInput'),
  equipmentTypeInput: document.getElementById('equipmentTypeInput'),
  equipmentSerialInput: document.getElementById('equipmentSerialInput'),
  equipmentTypeSuggestions: document.getElementById('equipmentTypeSuggestions'),
  equipmentFormError: document.getElementById('equipmentFormError'),
  issueDialog: document.getElementById('issueDialog'),
  issueForm: document.getElementById('issueForm'),
  issueEquipmentIdInput: document.getElementById('issueEquipmentIdInput'),
  issueEquipmentName: document.getElementById('issueEquipmentName'),
  issueEquipmentMeta: document.getElementById('issueEquipmentMeta'),
  issueBorrowerInput: document.getElementById('issueBorrowerInput'),
  issueDateInput: document.getElementById('issueDateInput'),
  issueFormError: document.getElementById('issueFormError')
};

let bannerTimerId = null;

function showBanner(message, variant = 'success') {
  if (bannerTimerId) {
    clearTimeout(bannerTimerId);
  }
  elements.statusBanner.textContent = message;
  elements.statusBanner.className = `status-banner ${variant}`;
  bannerTimerId = setTimeout(() => {
    elements.statusBanner.className = 'status-banner hidden';
  }, 5000);
}

function setFormError(errorElement, message) {
  if (!message) {
    errorElement.textContent = '';
    errorElement.classList.add('hidden');
    return;
  }
  errorElement.textContent = message;
  errorElement.classList.remove('hidden');
}

async function apiRequest(url, options = {}) {
  const response = await fetch(url, {
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {})
    },
    ...options
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error || `Ошибка HTTP ${response.status}`);
  }
  return payload;
}

function getTodayIsoDate() {
  return new Date().toISOString().slice(0, 10);
}

function switchTab(tabName) {
  state.activeTab = tabName;
  const isEquipment = tabName === 'equipment';

  elements.tabEquipment.classList.toggle('active', isEquipment);
  elements.tabEquipment.setAttribute('aria-selected', String(isEquipment));
  elements.panelEquipment.classList.toggle('hidden', !isEquipment);

  elements.tabLoans.classList.toggle('active', !isEquipment);
  elements.tabLoans.setAttribute('aria-selected', String(!isEquipment));
  elements.panelLoans.classList.toggle('hidden', isEquipment);
}

function createActionButton({ label, className, ariaLabel, disabled = false, onClick }) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = className;
  btn.textContent = label;
  btn.setAttribute('aria-label', ariaLabel);
  btn.disabled = disabled;
  btn.addEventListener('click', onClick);
  return btn;
}

function createTextCell(text) {
  const td = document.createElement('td');
  td.textContent = text;
  return td;
}

function renderTypeFilterOptions() {
  const currentValue = state.filters.type;
  elements.filterType.replaceChildren();

  const defaultOption = document.createElement('option');
  defaultOption.value = '';
  defaultOption.textContent = 'Все типы';
  elements.filterType.appendChild(defaultOption);

  elements.equipmentTypeSuggestions.replaceChildren();

  for (const typeName of state.types) {
    const option = document.createElement('option');
    option.value = typeName;
    option.textContent = typeName;
    elements.filterType.appendChild(option);

    const suggestion = document.createElement('option');
    suggestion.value = typeName;
    elements.equipmentTypeSuggestions.appendChild(suggestion);
  }

  elements.filterType.value = state.types.includes(currentValue) ? currentValue : '';
  state.filters.type = elements.filterType.value;
}

function renderEquipmentTable() {
  const tbody = elements.equipmentTableBody;
  tbody.replaceChildren();

  if (state.equipment.length === 0) {
    const row = document.createElement('tr');
    const cell = document.createElement('td');
    cell.colSpan = 6;
    cell.className = 'empty-cell';
    cell.textContent = 'Оборудование не найдено';
    row.appendChild(cell);
    tbody.appendChild(row);
    return;
  }

  for (const item of state.equipment) {
    const row = document.createElement('tr');

    row.appendChild(createTextCell(String(item.id)));
    row.appendChild(createTextCell(item.name));
    row.appendChild(createTextCell(item.type));
    row.appendChild(createTextCell(item.serial_number));

    const statusCell = document.createElement('td');
    const badge = document.createElement('span');
    const isInUse = item.status === 'in_use';
    badge.className = `badge ${isInUse ? 'badge-in-use' : 'badge-available'}`;
    badge.textContent = STATUS_LABELS[item.status] || item.status;
    statusCell.appendChild(badge);

    if (isInUse && item.current_borrower) {
      const note = document.createElement('span');
      note.className = 'holder-note';
      note.textContent = `${item.current_borrower} (с ${item.current_issue_date})`;
      statusCell.appendChild(note);
    }
    row.appendChild(statusCell);

    const actionsCell = document.createElement('td');
    const actionsWrap = document.createElement('div');
    actionsWrap.className = 'row-actions';

    if (isInUse && item.active_loan_id) {
      actionsWrap.appendChild(
        createActionButton({
          label: 'Вернуть',
          className: 'btn btn-secondary btn-sm',
          ariaLabel: `Оформить возврат оборудования ${item.name}`,
          onClick: () => handleReturnLoan(item.active_loan_id, item.name)
        })
      );
    } else {
      actionsWrap.appendChild(
        createActionButton({
          label: 'Выдать',
          className: 'btn btn-sm',
          ariaLabel: `Выдать оборудование ${item.name}`,
          disabled: isInUse,
          onClick: () => openIssueDialog(item)
        })
      );
    }

    actionsWrap.appendChild(
      createActionButton({
        label: 'Изменить',
        className: 'btn btn-secondary btn-sm',
        ariaLabel: `Редактировать оборудование ${item.name}`,
        onClick: () => openEditEquipmentDialog(item)
      })
    );

    actionsWrap.appendChild(
      createActionButton({
        label: 'Удалить',
        className: 'btn btn-danger btn-sm',
        ariaLabel: `Удалить оборудование ${item.name}`,
        disabled: isInUse,
        onClick: () => handleDeleteEquipment(item)
      })
    );

    actionsCell.appendChild(actionsWrap);
    row.appendChild(actionsCell);
    tbody.appendChild(row);
  }
}

function renderLoansTable() {
  const tbody = elements.loansTableBody;
  tbody.replaceChildren();
  elements.activeLoansCount.textContent = String(state.activeLoans.length);

  if (state.activeLoans.length === 0) {
    const row = document.createElement('tr');
    const cell = document.createElement('td');
    cell.colSpan = 7;
    cell.className = 'empty-cell';
    cell.textContent = 'Активных выдач нет';
    row.appendChild(cell);
    tbody.appendChild(row);
    return;
  }

  for (const loan of state.activeLoans) {
    const row = document.createElement('tr');

    row.appendChild(createTextCell(String(loan.id)));
    row.appendChild(createTextCell(loan.equipment_name));
    row.appendChild(createTextCell(loan.equipment_type));
    row.appendChild(createTextCell(loan.equipment_serial_number));
    row.appendChild(createTextCell(loan.borrower));
    row.appendChild(createTextCell(loan.issue_date));

    const actionsCell = document.createElement('td');
    actionsCell.appendChild(
      createActionButton({
        label: 'Вернуть',
        className: 'btn btn-secondary btn-sm',
        ariaLabel: `Вернуть оборудование ${loan.equipment_name}`,
        onClick: () => handleReturnLoan(loan.id, loan.equipment_name)
      })
    );

    row.appendChild(actionsCell);
    tbody.appendChild(row);
  }
}

async function loadEquipment() {
  const params = new URLSearchParams();
  if (state.filters.type) {
    params.set('type', state.filters.type);
  }
  if (state.filters.status) {
    params.set('status', state.filters.status);
  }
  const query = params.toString();
  state.equipment = await apiRequest(`/api/equipment${query ? `?${query}` : ''}`);
  renderEquipmentTable();
}

async function loadTypes() {
  state.types = await apiRequest('/api/equipment/types');
  renderTypeFilterOptions();
}

async function loadActiveLoans() {
  state.activeLoans = await apiRequest('/api/loans?active=true');
  renderLoansTable();
}

async function refreshAll() {
  try {
    await loadTypes();
    await Promise.all([loadEquipment(), loadActiveLoans()]);
  } catch (err) {
    showBanner(err.message, 'error');
  }
}

function openCreateEquipmentDialog() {
  elements.equipmentForm.reset();
  elements.equipmentIdInput.value = '';
  elements.equipmentDialogTitle.textContent = 'Добавить оборудование';
  setFormError(elements.equipmentFormError, '');
  elements.equipmentDialog.showModal();
  elements.equipmentNameInput.focus();
}

function openEditEquipmentDialog(item) {
  elements.equipmentIdInput.value = String(item.id);
  elements.equipmentNameInput.value = item.name;
  elements.equipmentTypeInput.value = item.type;
  elements.equipmentSerialInput.value = item.serial_number;
  elements.equipmentDialogTitle.textContent = `Редактировать оборудование #${item.id}`;
  setFormError(elements.equipmentFormError, '');
  elements.equipmentDialog.showModal();
  elements.equipmentNameInput.focus();
}

function openIssueDialog(item) {
  elements.issueForm.reset();
  elements.issueEquipmentIdInput.value = String(item.id);
  elements.issueEquipmentName.textContent = item.name;
  elements.issueEquipmentMeta.textContent = `${item.type} • Серийный №: ${item.serial_number}`;
  elements.issueDateInput.value = getTodayIsoDate();
  setFormError(elements.issueFormError, '');
  elements.issueDialog.showModal();
  elements.issueBorrowerInput.focus();
}

async function handleSaveEquipment(event) {
  event.preventDefault();
  setFormError(elements.equipmentFormError, '');

  const id = elements.equipmentIdInput.value.trim();
  const payload = {
    name: elements.equipmentNameInput.value.trim(),
    type: elements.equipmentTypeInput.value.trim(),
    serial_number: elements.equipmentSerialInput.value.trim()
  };

  if (!payload.name || !payload.type || !payload.serial_number) {
    setFormError(elements.equipmentFormError, 'Заполните все обязательные поля');
    return;
  }

  try {
    if (id) {
      await apiRequest(`/api/equipment/${id}`, {
        method: 'PUT',
        body: JSON.stringify(payload)
      });
      showBanner('Запись об оборудовании обновлена');
    } else {
      await apiRequest('/api/equipment', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      showBanner('Оборудование добавлено');
    }

    elements.equipmentDialog.close();
    await refreshAll();
  } catch (err) {
    setFormError(elements.equipmentFormError, err.message);
  }
}

async function handleIssueSubmit(event) {
  event.preventDefault();
  setFormError(elements.issueFormError, '');

  const payload = {
    equipment_id: Number(elements.issueEquipmentIdInput.value),
    borrower: elements.issueBorrowerInput.value.trim(),
    issue_date: elements.issueDateInput.value
  };

  if (!payload.borrower || !payload.issue_date) {
    setFormError(elements.issueFormError, 'Укажите получателя и дату выдачи');
    return;
  }

  try {
    await apiRequest('/api/loans', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    elements.issueDialog.close();
    showBanner('Оборудование выдано');
    await refreshAll();
  } catch (err) {
    setFormError(elements.issueFormError, err.message);
  }
}

async function handleReturnLoan(loanId, equipmentName) {
  try {
    await apiRequest(`/api/loans/${loanId}/return`, {
      method: 'POST',
      body: JSON.stringify({ return_date: getTodayIsoDate() })
    });
    showBanner(`Оборудование «${equipmentName}» возвращено`);
    await refreshAll();
  } catch (err) {
    showBanner(err.message, 'error');
  }
}

async function handleDeleteEquipment(item) {
  const confirmed = window.confirm(`Удалить оборудование «${item.name}» (${item.serial_number})?`);
  if (!confirmed) {
    return;
  }

  try {
    await apiRequest(`/api/equipment/${item.id}`, { method: 'DELETE' });
    showBanner(`Оборудование «${item.name}» удалено`);
    await refreshAll();
  } catch (err) {
    showBanner(err.message, 'error');
  }
}

function bindEvents() {
  elements.tabEquipment.addEventListener('click', () => switchTab('equipment'));
  elements.tabLoans.addEventListener('click', () => switchTab('loans'));

  elements.filterType.addEventListener('change', async () => {
    state.filters.type = elements.filterType.value;
    try {
      await loadEquipment();
    } catch (err) {
      showBanner(err.message, 'error');
    }
  });

  elements.filterStatus.addEventListener('change', async () => {
    state.filters.status = elements.filterStatus.value;
    try {
      await loadEquipment();
    } catch (err) {
      showBanner(err.message, 'error');
    }
  });

  elements.resetFiltersBtn.addEventListener('click', async () => {
    state.filters.type = '';
    state.filters.status = '';
    elements.filterType.value = '';
    elements.filterStatus.value = '';
    try {
      await loadEquipment();
    } catch (err) {
      showBanner(err.message, 'error');
    }
  });

  elements.addEquipmentBtn.addEventListener('click', openCreateEquipmentDialog);
  elements.equipmentForm.addEventListener('submit', handleSaveEquipment);
  elements.issueForm.addEventListener('submit', handleIssueSubmit);

  if (elements.installBtn) {
    elements.installBtn.addEventListener('click', async () => {
      if (!deferredInstallPrompt) return;
      deferredInstallPrompt.prompt();
      const { outcome } = await deferredInstallPrompt.userChoice;
      console.log('[PWA] Результат установки:', outcome);
      deferredInstallPrompt = null;
      elements.installBtn.style.display = 'none';
    });
  }

  document.querySelectorAll('[data-close-dialog]').forEach((button) => {
    button.addEventListener('click', () => {
      const dialogId = button.getAttribute('data-close-dialog');
      const dialog = document.getElementById(dialogId);
      if (dialog && dialog.open) {
        dialog.close();
      }
    });
  });
}

document.addEventListener('DOMContentLoaded', () => {
  updateOnlineStatus();
  bindEvents();
  refreshAll();
});
