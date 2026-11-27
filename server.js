const path = require('path');
const express = require('express');
const db = require('./db');

const app = express();
const PORT = process.env.PORT || 3002;

const VALID_STATUSES = new Set(Object.values(db.EQUIPMENT_STATUS));
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

function parsePositiveInt(value) {
  if (value === undefined || value === null || typeof value === 'boolean') {
    return null;
  }
  const num = Number(value);
  return Number.isInteger(num) && num > 0 ? num : null;
}

function normalizeRequiredString(value) {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function getTodayIsoDate() {
  return new Date().toISOString().slice(0, 10);
}

function isValidIsoDate(dateStr) {
  if (typeof dateStr !== 'string' || !ISO_DATE_RE.test(dateStr)) {
    return false;
  }
  const parsed = new Date(`${dateStr}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === dateStr;
}

app.get('/api/equipment/types', async (_req, res) => {
  try {
    const types = await db.getEquipmentTypes();
    res.json(types);
  } catch (err) {
    res.status(500).json({ error: 'Ошибка сервера при получении типов: ' + err.message });
  }
});

app.get('/api/equipment', async (req, res) => {
  try {
    const { status, type } = req.query;

    if (status !== undefined && status !== '' && !VALID_STATUSES.has(status)) {
      return res.status(400).json({
        error: 'Некорректный статус фильтра. Допустимые значения: available, in_use'
      });
    }

    const filterStatus = status && status !== '' ? status : undefined;
    const filterType = typeof type === 'string' && type.trim() !== '' ? type.trim() : undefined;

    const list = await db.getEquipmentList({ status: filterStatus, type: filterType });
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: 'Ошибка сервера при получении списка оборудования: ' + err.message });
  }
});

app.get('/api/equipment/:id', async (req, res) => {
  try {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ error: 'Некорректный идентификатор оборудования' });
    }

    const item = await db.getEquipmentById(id);
    if (!item) {
      return res.status(404).json({ error: 'Оборудование не найдено' });
    }

    res.json(item);
  } catch (err) {
    res.status(500).json({ error: 'Ошибка сервера при получении оборудования: ' + err.message });
  }
});

app.post('/api/equipment', async (req, res) => {
  try {
    const name = normalizeRequiredString(req.body?.name);
    const type = normalizeRequiredString(req.body?.type);
    const serialNumber = normalizeRequiredString(req.body?.serial_number);

    if (!name || !type || !serialNumber) {
      return res.status(400).json({
        error: 'Поля name, type и serial_number обязательны и не должны быть пустыми'
      });
    }

    const created = await db.createEquipment({
      name,
      type,
      serial_number: serialNumber
    });

    res.status(201).json(created);
  } catch (err) {
    if (err && err.code === 'SQLITE_CONSTRAINT') {
      return res.status(409).json({ error: 'Оборудование с таким серийным номером уже существует' });
    }
    res.status(500).json({ error: 'Ошибка сервера при добавлении оборудования: ' + err.message });
  }
});

app.put('/api/equipment/:id', async (req, res) => {
  try {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ error: 'Некорректный идентификатор оборудования' });
    }

    const { name, type, serial_number } = req.body || {};

    if (name === undefined && type === undefined && serial_number === undefined) {
      return res.status(400).json({ error: 'Не переданы поля для обновления' });
    }

    const nextName = name !== undefined ? normalizeRequiredString(name) : undefined;
    const nextType = type !== undefined ? normalizeRequiredString(type) : undefined;
    const nextSerial = serial_number !== undefined ? normalizeRequiredString(serial_number) : undefined;

    if (
      (name !== undefined && !nextName) ||
      (type !== undefined && !nextType) ||
      (serial_number !== undefined && !nextSerial)
    ) {
      return res.status(400).json({ error: 'Поля name, type и serial_number не могут быть пустыми' });
    }

    const updated = await db.updateEquipment(id, {
      name: nextName,
      type: nextType,
      serial_number: nextSerial
    });

    if (!updated) {
      return res.status(404).json({ error: 'Оборудование не найдено' });
    }

    res.json(updated);
  } catch (err) {
    if (err && err.code === 'SQLITE_CONSTRAINT') {
      return res.status(409).json({ error: 'Оборудование с таким серийным номером уже существует' });
    }
    res.status(500).json({ error: 'Ошибка сервера при обновлении оборудования: ' + err.message });
  }
});

app.delete('/api/equipment/:id', async (req, res) => {
  try {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ error: 'Некорректный идентификатор оборудования' });
    }

    const result = await db.deleteEquipment(id);
    if (result.status === 'not_found') {
      return res.status(404).json({ error: 'Оборудование не найдено' });
    }
    if (result.status === 'in_use') {
      return res.status(409).json({
        error: 'Нельзя удалить оборудование, пока оно находится в использовании. Сначала оформите возврат.'
      });
    }

    res.json({ message: 'Оборудование удалено', id });
  } catch (err) {
    res.status(500).json({ error: 'Ошибка сервера при удалении оборудования: ' + err.message });
  }
});

app.get('/api/loans', async (req, res) => {
  try {
    const activeOnly = req.query.active === 'true';
    let equipmentId;

    if (req.query.equipment_id !== undefined) {
      equipmentId = parsePositiveInt(req.query.equipment_id);
      if (!equipmentId) {
        return res.status(400).json({ error: 'Параметр equipment_id должен быть положительным целым числом' });
      }
    }

    const loans = await db.getLoans({ activeOnly, equipmentId });
    res.json(loans);
  } catch (err) {
    res.status(500).json({ error: 'Ошибка сервера при получении списка выдач: ' + err.message });
  }
});

app.post('/api/loans', async (req, res) => {
  try {
    const equipmentId = parsePositiveInt(req.body?.equipment_id);
    const borrower = normalizeRequiredString(req.body?.borrower);
    const rawIssueDate = req.body?.issue_date;
    const issueDate = rawIssueDate !== undefined && rawIssueDate !== '' ? String(rawIssueDate).trim() : getTodayIsoDate();

    if (!equipmentId) {
      return res.status(400).json({ error: 'Поле equipment_id обязательно и должно быть положительным целым числом' });
    }

    if (!borrower) {
      return res.status(400).json({ error: 'Поле borrower (кому выдано) обязательно' });
    }

    if (!isValidIsoDate(issueDate)) {
      return res.status(400).json({ error: 'Поле issue_date должно быть корректной датой в формате ГГГГ-ММ-ДД' });
    }

    const result = await db.issueEquipment({
      equipment_id: equipmentId,
      borrower,
      issue_date: issueDate
    });

    if (result.status === 'not_found') {
      return res.status(404).json({ error: 'Указанное оборудование не найдено' });
    }

    if (result.status === 'already_issued') {
      return res.status(409).json({
        error: 'Оборудование уже выдано и находится в использовании. Повторная выдача запрещена.'
      });
    }

    res.status(201).json(result.loan);
  } catch (err) {
    res.status(500).json({ error: 'Ошибка сервера при оформлении выдачи: ' + err.message });
  }
});

app.post('/api/loans/:id/return', async (req, res) => {
  try {
    const loanId = parsePositiveInt(req.params.id);
    if (!loanId) {
      return res.status(400).json({ error: 'Некорректный идентификатор выдачи' });
    }

    const rawReturnDate = req.body?.return_date;
    const returnDate = rawReturnDate !== undefined && rawReturnDate !== '' ? String(rawReturnDate).trim() : getTodayIsoDate();

    if (!isValidIsoDate(returnDate)) {
      return res.status(400).json({ error: 'Поле return_date должно быть корректной датой в формате ГГГГ-ММ-ДД' });
    }

    const result = await db.returnLoan(loanId, returnDate);

    if (result.status === 'not_found') {
      return res.status(404).json({ error: 'Запись о выдаче не найдена' });
    }

    if (result.status === 'already_returned') {
      return res.status(409).json({ error: 'Оборудование по данной выдаче уже возвращено' });
    }

    if (result.status === 'invalid_date') {
      return res.status(400).json({ error: 'Дата возврата не может быть раньше даты выдачи' });
    }

    res.json(result.loan);
  } catch (err) {
    res.status(500).json({ error: 'Ошибка сервера при оформлении возврата: ' + err.message });
  }
});

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API-маршрут не найден' });
});

app.use((err, _req, res, _next) => {
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Некорректный JSON в теле запроса' });
  }
  res.status(500).json({ error: 'Внутренняя ошибка сервера' });
});

async function startServer() {
  await db.initDb();
  return app.listen(PORT, () => {
    console.log(`Сервер запущен на http://localhost:${PORT}`);
  });
}

if (require.main === module) {
  startServer().catch((err) => {
    console.error('Не удалось запустить сервер:', err);
    process.exit(1);
  });
}

module.exports = { app, startServer };
