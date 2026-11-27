# Лабораторная работа №8. Система учёта оборудования (лаборатория)

**Выполнил:** Лесников Лев, группа 932402  
**Вариант:** 20, тема «Система учёта оборудования» (лаборатория)

## Цель и функциональность
Веб-приложение для учёта лабораторного оборудования на базе стека **HTML5, CSS3, JS (ES6+), Node.js, Express, SQLite**.

Реализованные возможности согласно варианту 20:
- Полный **CRUD оборудования**: добавление, просмотр в таблице, редактирование, удаление.
- **Выдача и возврат оборудования**: модальное окно оформления выдачи, перевод статуса в «В использовании» (`in_use`) и возврат в статус «В наличии» (`available`).
- **Защита от двойной выдачи**: проверка статуса на клиенте и сервере, атомарная `BEGIN IMMEDIATE` транзакция и частичный уникальный индекс SQLite `idx_loans_active_equipment` по условию `WHERE return_date IS NULL`.
- **Фильтрация по статусу и типу** оборудования.
- **Список активных выдач** во вкладке «Активные выдачи» с возможностью быстрого возврата.
- **Адаптивная вёрстка**, семантические теги, `aria`-атрибуты доступности и защита от XSS (рендеринг через `textContent` и `createElement` без `innerHTML`).

## Структура проекта
- `server.js` — Express-сервер, раздача статики из `public/`, REST API с валидацией входных данных и обработкой ошибок (`400`, `404`, `409`, `500`).
- `db.js` — инициализация SQLite (`equipment.db`), создание таблиц, индексов, начальное заполнение данных и функции работы с БД.
- `public/index.html` — семантическая разметка страницы, табы, модальные окна (`<dialog>`) и подключение PWA-манифеста.
- `public/style.css` — адаптивные стили (mobile-first, Flexbox/Grid).
- `public/app.js` — клиентская логика на ES6+ (`fetch`, `async/await`), регистрация Service Worker и кнопка установки PWA.
- `public/manifest.json` — Web App Manifest для установки сайта как PWA-приложения (`display: standalone`).
- `public/sw.js` — Service Worker для кэширования статических ресурсов и GET-ответов API в офлайн-режиме.
- `public/icons/` — иконки приложения (`icon-192.png`, `icon-512.png`).
- `test.js` — автотесты API и защиты от повторной выдачи.
- `package.json` — зависимости (`express`, `sqlite3`) и скрипты запуска.

## Схема базы данных и ER-диаграмма

<img width="748" height="244" alt="image" src="https://github.com/user-attachments/assets/461cea5c-3bc6-4fe9-8de7-1c3797f8f9ae" />


Текстовое описание таблиц:
- `equipment(id, name, type, serial_number, status)` — хранит единицы лабораторного оборудования. `status` принимает значения `'available'` («В наличии») или `'in_use'` («В использовании»).
- `loans(id, equipment_id, borrower, issue_date, return_date)` — журнал выдач. Если `return_date IS NULL`, выдача считается активной. Уникальный индекс `idx_loans_active_equipment ON loans(equipment_id) WHERE return_date IS NULL` запрещает существование двух активных выдач для одного прибора.

## API-эндпоинты

| Метод | Маршрут | Назначение |
| --- | --- | --- |
| `GET` | `/api/equipment` | Список оборудования с активной выдачей. Параметры: `?status=available\|in_use`, `?type=...` |
| `GET` | `/api/equipment/types` | Список уникальных типов оборудования для фильтра |
| `GET` | `/api/equipment/:id` | Получить одну единицу оборудования по `id` |
| `POST` | `/api/equipment` | Добавить оборудование (`name`, `type`, `serial_number`) |
| `PUT` | `/api/equipment/:id` | Обновить данные оборудования (`name`, `type`, `serial_number`) |
| `DELETE` | `/api/equipment/:id` | Удалить оборудование (запрещено со статусом `in_use` — `409`) |
| `GET` | `/api/loans` | Список выдач. Параметры: `?active=true`, `?equipment_id=...` |
| `POST` | `/api/loans` | Выдать оборудование (`equipment_id`, `borrower`, `issue_date`). При повторной выдаче возвращает `409` |
| `POST` | `/api/loans/:id/return` | Оформить возврат по `id` выдачи (опционально `return_date`) |

## Инструкция по запуску и проверке
1. Установить зависимости:
   ```powershell
   npm install
   ```
2. Запустить сервер:
   ```powershell
   npm start
   ```
   Приложение будет доступно по адресу `http://localhost:3002`.

## Примеры запросов

### PowerShell (`Invoke-RestMethod`)
- Получить всё оборудование с фильтром по статусу:
  ```powershell
  Invoke-RestMethod -Uri "http://localhost:3000/api/equipment?status=available" -Method GET
  ```
- Добавить оборудование:
  ```powershell
  Invoke-RestMethod -Uri "http://localhost:3000/api/equipment" -Method POST -ContentType "application/json" -Body '{"name": "Генератор сигналов", "type": "Измерительный прибор", "serial_number": "GEN-2026-01"}'
  ```
- Оформить выдачу оборудования с `id=2`:
  ```powershell
  Invoke-RestMethod -Uri "http://localhost:3000/api/loans" -Method POST -ContentType "application/json" -Body '{"equipment_id": 2, "borrower": "Соколов П.А.", "issue_date": "2026-11-27"}'
  ```
- Попытка повторной выдачи того же оборудования (вернёт `409 Conflict`):
  ```powershell
  Invoke-RestMethod -Uri "http://localhost:3000/api/loans" -Method POST -ContentType "application/json" -Body '{"equipment_id": 2, "borrower": "Другой сотрудник"}'
  ```
- Получить список активных выдач:
  ```powershell
  Invoke-RestMethod -Uri "http://localhost:3000/api/loans?active=true" -Method GET
  ```
- Оформить возврат выдачи с `id=1`:
  ```powershell
  Invoke-RestMethod -Uri "http://localhost:3000/api/loans/1/return" -Method POST -ContentType "application/json" -Body '{"return_date": "2026-11-27"}'
  ```

### cURL
```bash
# Список оборудования с фильтром по типу
curl "http://localhost:3000/api/equipment?type=%D0%9E%D0%BF%D1%82%D0%B8%D0%BA%D0%B0"

# Добавление оборудования
curl -X POST http://localhost:3000/api/equipment \
  -H "Content-Type: application/json" \
  -d '{"name":"Спектрометр","type":"Оптика","serial_number":"SPEC-101"}'

# Выдача оборудования
curl -X POST http://localhost:3000/api/loans \
  -H "Content-Type: application/json" \
  -d '{"equipment_id":2,"borrower":"Соколов П.А.","issue_date":"2026-11-27"}'

# Активные выдачи
curl "http://localhost:3000/api/loans?active=true"

# Возврат
curl -X POST http://localhost:3000/api/loans/1/return \
  -H "Content-Type: application/json" \
  -d '{"return_date":"2026-11-27"}'
```


## Примеры работы
<img width="2560" height="1440" alt="image" src="https://github.com/user-attachments/assets/f173df4a-5537-4f14-b44e-b7fa71687828" />
<img width="2560" height="1440" alt="image" src="https://github.com/user-attachments/assets/cf50d277-4655-4edb-88c2-ec0e3cc54000" />
<img width="2560" height="1440" alt="image" src="https://github.com/user-attachments/assets/e0755983-8213-4a68-bb11-5887c46491ce" />
<img width="2560" height="1440" alt="image" src="https://github.com/user-attachments/assets/4c81ddbc-71e4-43a5-b6f1-6c4dbbfb0c0b" />
<img width="2560" height="1440" alt="image" src="https://github.com/user-attachments/assets/4c5fe8ad-7519-4793-8820-385461b8dd7a" />
<img width="2560" height="1433" alt="image" src="https://github.com/user-attachments/assets/18fc906c-fc26-4a8c-96f9-28383650b138" />





