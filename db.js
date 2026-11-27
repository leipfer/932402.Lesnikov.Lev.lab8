const path = require('path');
const sqlite3 = require('sqlite3').verbose();

const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'equipment.db');

const EQUIPMENT_STATUS = Object.freeze({
  AVAILABLE: 'available',
  IN_USE: 'in_use'
});

let db = null;

function getDatabase(dbPath = DB_PATH) {
  if (!db) {
    db = new sqlite3.Database(dbPath, (err) => {
      if (err) {
        console.error('Ошибка подключения к базе данных SQLite:', err.message);
      }
    });
  }
  return db;
}

function closeDatabase() {
  return new Promise((resolve, reject) => {
    if (!db) {
      return resolve();
    }
    const instance = db;
    db = null;
    instance.close((err) => {
      if (err) return reject(err);
      resolve();
    });
  });
}

function runQuery(dbInstance, sql, params = []) {
  return new Promise((resolve, reject) => {
    dbInstance.run(sql, params, function (err) {
      if (err) return reject(err);
      resolve({ lastID: this.lastID, changes: this.changes });
    });
  });
}

function getQuery(dbInstance, sql, params = []) {
  return new Promise((resolve, reject) => {
    dbInstance.get(sql, params, (err, row) => {
      if (err) return reject(err);
      resolve(row || null);
    });
  });
}

function allQuery(dbInstance, sql, params = []) {
  return new Promise((resolve, reject) => {
    dbInstance.all(sql, params, (err, rows) => {
      if (err) return reject(err);
      resolve(rows);
    });
  });
}

async function initDb(dbInstance = getDatabase()) {
  await runQuery(dbInstance, 'PRAGMA foreign_keys = ON');

  await runQuery(
    dbInstance,
    `
      CREATE TABLE IF NOT EXISTS equipment (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        type TEXT NOT NULL,
        serial_number TEXT NOT NULL UNIQUE,
        status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'in_use'))
      )
    `
  );

  await runQuery(
    dbInstance,
    `
      CREATE TABLE IF NOT EXISTS loans (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        equipment_id INTEGER NOT NULL,
        borrower TEXT NOT NULL,
        issue_date TEXT NOT NULL,
        return_date TEXT DEFAULT NULL,
        FOREIGN KEY (equipment_id) REFERENCES equipment(id) ON DELETE CASCADE
      )
    `
  );

  // Частичный уникальный индекс гарантирует на уровне БД, что у одного оборудования
  // может быть не более одной активной выдачи (где return_date IS NULL).
  await runQuery(
    dbInstance,
    `
      CREATE UNIQUE INDEX IF NOT EXISTS idx_loans_active_equipment
      ON loans(equipment_id)
      WHERE return_date IS NULL
    `
  );

  if (process.env.NODE_ENV !== 'test') {
    await seedInitialData(dbInstance);
  }
}

async function seedInitialData(dbInstance = getDatabase()) {
  const row = await getQuery(dbInstance, 'SELECT COUNT(*) AS count FROM equipment');
  if (!row || row.count > 0) {
    return;
  }

  const initialEquipment = [
    ['Осциллограф Rigol DS1054Z', 'Измерительный прибор', 'RIGOL-1054-001', EQUIPMENT_STATUS.IN_USE],
    ['Мультиметр Fluke 87V', 'Измерительный прибор', 'FLUKE-87V-014', EQUIPMENT_STATUS.AVAILABLE],
    ['Паяльная станция Hakko FX-888D', 'Паяльное оборудование', 'HAKKO-888-003', EQUIPMENT_STATUS.IN_USE],
    ['Лабораторный блок питания Korad KA3005D', 'Источник питания', 'KORAD-3005-009', EQUIPMENT_STATUS.AVAILABLE],
    ['Логический анализатор Saleae Logic Pro 8', 'Анализатор', 'SALEAE-LP8-002', EQUIPMENT_STATUS.AVAILABLE],
    ['Микроскоп МБС-10', 'Оптика', 'MBS10-OPT-007', EQUIPMENT_STATUS.AVAILABLE]
  ];

  for (const item of initialEquipment) {
    await runQuery(
      dbInstance,
      'INSERT INTO equipment (name, type, serial_number, status) VALUES (?, ?, ?, ?)',
      item
    );
  }

  const today = new Date().toISOString().slice(0, 10);
  const initialLoans = [
    [1, 'Иванов А.С.', today, null],
    [3, 'Петрова М.В.', today, null],
    [2, 'Сидоров Д.К.', '2026-10-15', '2026-10-20']
  ];

  for (const loan of initialLoans) {
    await runQuery(
      dbInstance,
      'INSERT INTO loans (equipment_id, borrower, issue_date, return_date) VALUES (?, ?, ?, ?)',
      loan
    );
  }
}

async function getEquipmentList({ status, type } = {}) {
  const dbInstance = getDatabase();
  const conditions = [];
  const params = [];

  if (status) {
    conditions.push('e.status = ?');
    params.push(status);
  }

  if (type) {
    conditions.push('e.type = ?');
    params.push(type);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  // Соединяем оборудование с активной выдачей (return_date IS NULL),
  // чтобы сразу отображать держателя и идентификатор активной выдачи для возврата.
  const sql = `
    SELECT
      e.id,
      e.name,
      e.type,
      e.serial_number,
      e.status,
      l.id AS active_loan_id,
      l.borrower AS current_borrower,
      l.issue_date AS current_issue_date
    FROM equipment e
    LEFT JOIN loans l
      ON l.equipment_id = e.id AND l.return_date IS NULL
    ${whereClause}
    ORDER BY e.id ASC
  `;

  return allQuery(dbInstance, sql, params);
}

async function getEquipmentTypes() {
  const dbInstance = getDatabase();
  const rows = await allQuery(
    dbInstance,
    'SELECT DISTINCT type FROM equipment ORDER BY type COLLATE NOCASE ASC'
  );
  return rows.map((row) => row.type);
}

async function getEquipmentById(id) {
  const dbInstance = getDatabase();
  const sql = `
    SELECT
      e.id,
      e.name,
      e.type,
      e.serial_number,
      e.status,
      l.id AS active_loan_id,
      l.borrower AS current_borrower,
      l.issue_date AS current_issue_date
    FROM equipment e
    LEFT JOIN loans l
      ON l.equipment_id = e.id AND l.return_date IS NULL
    WHERE e.id = ?
  `;
  return getQuery(dbInstance, sql, [id]);
}

async function createEquipment({ name, type, serial_number }) {
  const dbInstance = getDatabase();
  const result = await runQuery(
    dbInstance,
    `
      INSERT INTO equipment (name, type, serial_number, status)
      VALUES (?, ?, ?, ?)
    `,
    [name, type, serial_number, EQUIPMENT_STATUS.AVAILABLE]
  );
  return getEquipmentById(result.lastID);
}

async function updateEquipment(id, { name, type, serial_number }) {
  const dbInstance = getDatabase();
  const existing = await getEquipmentById(id);
  if (!existing) {
    return null;
  }

  const nextName = name !== undefined ? name : existing.name;
  const nextType = type !== undefined ? type : existing.type;
  const nextSerial = serial_number !== undefined ? serial_number : existing.serial_number;

  await runQuery(
    dbInstance,
    `
      UPDATE equipment
      SET name = ?, type = ?, serial_number = ?
      WHERE id = ?
    `,
    [nextName, nextType, nextSerial, id]
  );

  return getEquipmentById(id);
}

async function deleteEquipment(id) {
  const dbInstance = getDatabase();
  const existing = await getEquipmentById(id);
  if (!existing) {
    return { status: 'not_found' };
  }

  if (existing.status === EQUIPMENT_STATUS.IN_USE || existing.active_loan_id !== null) {
    return { status: 'in_use' };
  }

  const result = await runQuery(dbInstance, 'DELETE FROM equipment WHERE id = ?', [id]);
  return { status: result.changes > 0 ? 'deleted' : 'not_found' };
}

async function getLoans({ activeOnly = false, equipmentId } = {}) {
  const dbInstance = getDatabase();
  const conditions = [];
  const params = [];

  if (activeOnly) {
    conditions.push('l.return_date IS NULL');
  }

  if (equipmentId !== undefined && equipmentId !== null) {
    conditions.push('l.equipment_id = ?');
    params.push(equipmentId);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const sql = `
    SELECT
      l.id,
      l.equipment_id,
      l.borrower,
      l.issue_date,
      l.return_date,
      e.name AS equipment_name,
      e.type AS equipment_type,
      e.serial_number AS equipment_serial_number,
      e.status AS equipment_status
    FROM loans l
    INNER JOIN equipment e ON e.id = l.equipment_id
    ${whereClause}
    ORDER BY l.return_date IS NULL DESC, l.issue_date DESC, l.id DESC
  `;

  return allQuery(dbInstance, sql, params);
}

async function getLoanById(id) {
  const dbInstance = getDatabase();
  const sql = `
    SELECT
      l.id,
      l.equipment_id,
      l.borrower,
      l.issue_date,
      l.return_date,
      e.name AS equipment_name,
      e.type AS equipment_type,
      e.serial_number AS equipment_serial_number,
      e.status AS equipment_status
    FROM loans l
    INNER JOIN equipment e ON e.id = l.equipment_id
    WHERE l.id = ?
  `;
  return getQuery(dbInstance, sql, [id]);
}

async function issueEquipment({ equipment_id, borrower, issue_date }) {
  const dbInstance = getDatabase();

  // Используем IMMEDIATE-транзакцию, чтобы исключить состояние гонки
  // при одновременных попытках выдать одно и то же оборудование дважды.
  await runQuery(dbInstance, 'BEGIN IMMEDIATE TRANSACTION');
  try {
    const equipment = await getQuery(
      dbInstance,
      'SELECT id, status FROM equipment WHERE id = ?',
      [equipment_id]
    );

    if (!equipment) {
      await runQuery(dbInstance, 'ROLLBACK');
      return { status: 'not_found' };
    }

    const activeLoan = await getQuery(
      dbInstance,
      'SELECT id FROM loans WHERE equipment_id = ? AND return_date IS NULL',
      [equipment_id]
    );

    if (equipment.status === EQUIPMENT_STATUS.IN_USE || activeLoan) {
      await runQuery(dbInstance, 'ROLLBACK');
      return { status: 'already_issued' };
    }

    const insertResult = await runQuery(
      dbInstance,
      `
        INSERT INTO loans (equipment_id, borrower, issue_date, return_date)
        VALUES (?, ?, ?, NULL)
      `,
      [equipment_id, borrower, issue_date]
    );

    await runQuery(
      dbInstance,
      'UPDATE equipment SET status = ? WHERE id = ?',
      [EQUIPMENT_STATUS.IN_USE, equipment_id]
    );

    await runQuery(dbInstance, 'COMMIT');
    const createdLoan = await getLoanById(insertResult.lastID);
    return { status: 'created', loan: createdLoan };
  } catch (err) {
    try {
      await runQuery(dbInstance, 'ROLLBACK');
    } catch (_rollbackErr) {
      // ignore rollback errors when transaction already aborted
    }
    if (err && err.code === 'SQLITE_CONSTRAINT') {
      return { status: 'already_issued' };
    }
    throw err;
  }
}

async function returnLoan(loanId, returnDate) {
  const dbInstance = getDatabase();

  await runQuery(dbInstance, 'BEGIN IMMEDIATE TRANSACTION');
  try {
    const loan = await getQuery(
      dbInstance,
      'SELECT id, equipment_id, issue_date, return_date FROM loans WHERE id = ?',
      [loanId]
    );

    if (!loan) {
      await runQuery(dbInstance, 'ROLLBACK');
      return { status: 'not_found' };
    }

    if (loan.return_date !== null) {
      await runQuery(dbInstance, 'ROLLBACK');
      return { status: 'already_returned' };
    }

    if (returnDate < loan.issue_date) {
      await runQuery(dbInstance, 'ROLLBACK');
      return { status: 'invalid_date' };
    }

    await runQuery(
      dbInstance,
      'UPDATE loans SET return_date = ? WHERE id = ?',
      [returnDate, loanId]
    );

    await runQuery(
      dbInstance,
      'UPDATE equipment SET status = ? WHERE id = ?',
      [EQUIPMENT_STATUS.AVAILABLE, loan.equipment_id]
    );

    await runQuery(dbInstance, 'COMMIT');
    const updatedLoan = await getLoanById(loanId);
    return { status: 'returned', loan: updatedLoan };
  } catch (err) {
    try {
      await runQuery(dbInstance, 'ROLLBACK');
    } catch (_rollbackErr) {
      // ignore rollback errors
    }
    throw err;
  }
}

module.exports = {
  EQUIPMENT_STATUS,
  getDatabase,
  closeDatabase,
  initDb,
  getEquipmentList,
  getEquipmentTypes,
  getEquipmentById,
  createEquipment,
  updateEquipment,
  deleteEquipment,
  getLoans,
  getLoanById,
  issueEquipment,
  returnLoan
};
