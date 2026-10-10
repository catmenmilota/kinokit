# Сторонние компоненты

MIT для KinoKIT не заменяет лицензии зависимостей. Список ниже соответствует `package-lock.json` на 10 октября 2026 года. Полные уведомления доступных локально пакетов сохранены в [THIRD_PARTY_LICENSES.txt](public/THIRD_PARTY_LICENSES.txt); Vite копирует этот файл из `public` при последующей разрешённой сборке.

## Прямые зависимости

| Компонент | Версия lockfile | Лицензия | Источник |
| --- | --- | --- | --- |
| TipTap: core, highlight, paragraph, pm, react, starter-kit | 3.31.4 | MIT | [TipTap](https://github.com/ueberdosis/tiptap) |
| @xmldom/xmldom | 0.9.12 | MIT | [xmldom](https://github.com/xmldom/xmldom) |
| docx | 9.9.0 | MIT | [docx](https://github.com/dolanmiu/docx) |
| react / react-dom | 19.3.0 | MIT | [React](https://github.com/facebook/react) |
| sql.js | 1.14.2 | MIT; дополнительные уведомления включены в пакет | [sql.js](https://github.com/sql-js/sql.js) |
| @types/react / react-dom | 19.3.0 | MIT | [DefinitelyTyped](https://github.com/DefinitelyTyped/DefinitelyTyped) |
| @types/sql.js | 1.4.11 | MIT | [DefinitelyTyped](https://github.com/DefinitelyTyped/DefinitelyTyped) |
| @vitejs/plugin-react | 5.2.0 | MIT | [vite-plugin-react](https://github.com/vitejs/vite-plugin-react) |
| jszip | 3.10.2 | MIT OR GPL-3.0-or-later; для проекта используется вариант MIT | [JSZip](https://github.com/Stuk/jszip) |
| typescript | 5.9.3 | Apache-2.0 | [TypeScript](https://github.com/microsoft/TypeScript) |
| vite | 7.3.7 | MIT | [Vite](https://github.com/vitejs/vite) |
| vitest | 3.2.7 | MIT | [Vitest](https://github.com/vitest-dev/vitest) |

Включены найденные LICENSE/COPYING/NOTICE/COPYRIGHT-файлы 175 установленных пакетов и отдельные лицензии `hash.js` и `isarray` из README. У `stackback` локально найдена декларация MIT в package.json, отдельного полного текста нет; это зависимость инструментов проверки, а не собственный код KinoKIT. Неустановленные платформенные пакеты esbuild/Rollup, fsevents и lzma не проверены по содержимому. При распространении их бинарных файлов сохраняйте уведомления соответствующих поставщиков; снимок не заявляется исчерпывающим аудитом всех платформ.

## Изображения, бренд и данные

Иконка кита и интерфейс создавались для KinoKIT; внешние логотипы KIT Scenarist/FilmToolz не включены. Упоминания сторонних программ обозначают совместимость и назначение, а не аффилированность или одобрение.

Скриншоты лендинга находятся в `public/landing/` и показывают синтетический проект. Реальные сценарии, исходные документы пользователя и данные сервиса исключены из репозитория. Изменение лицензии кода не предоставляет права на загружаемые пользователями материалы.

При обновлении lockfile пересоберите перечень уведомлений из пакетов, сохраняя тексты и атрибуцию. Наличие уведомлений не означает выполнение аудита уязвимостей, сборки или проверки готового дистрибутива.
