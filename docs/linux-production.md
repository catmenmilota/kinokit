# Продакшен на Linux

## Обновление одной командой

После получения скрипта из репозитория:

```bash
git pull --ff-only
./update-linux.sh
```

Или `bash update-linux.sh`, если файловая система не сохраняет исполняемый бит. Из любого каталога можно вызвать `/srv/kinokit/update-linux.sh /srv/kinokit`.

Нужны Bash 4+, Git, Docker Engine, Docker Compose plugin и `flock` (util-linux). GitHub-доступ к приватному репозиторию и доступ к Docker должны быть настроены для пользователя, запускающего скрипт. Скрипт использует текущую ветку и её upstream. При незакоммиченных изменениях, detached HEAD, отсутствии upstream или недоступном Docker обновление останавливается до сборки и замены контейнера.

Порядок: захват ID прежнего контейнера/образа сервиса `kinokit`, `git pull --ff-only`, сборка нового образа с обновлением базовых образов, принудительное пересоздание контейнера, проверка состояния running и удаление прежних образов по сохранённым ID. Если новый образ совпал с прежним, используемый ID сохраняется. Общий image prune не выполняется; образы, используемые другими контейнерами, не удаляются принудительно. Томам команды удаления не передаются. При ошибке сборки работающий контейнер остаётся; после начала пересоздания автоматического отката нет. На время замены возможен короткий перерыв.

Используются порт и настройки из `compose.yaml`. Если прежде запускали с другим именем Compose-проекта, задайте то же `COMPOSE_PROJECT_NAME`. Для полного пользовательского compose-файла вне репозитория:

```bash
COMPOSE_PROJECT_NAME=kinokit KINOKIT_COMPOSE_FILE=/srv/config/kinokit.yaml /srv/kinokit/update-linux.sh
```

Этот файл должен определять сервис `kinokit` и корректный путь build.context к репозиторию. Локальная правка отслеживаемого compose.yaml блокирует pull: сохраните настройки отдельным файлом или коммитом. Скрипт сериализует обновления одного checkout через flock. Он проверен чтением исходника; Docker-сборка и запуск не выполнялись.

## Простой вариант: Docker

Нужны Docker Engine и плагин Docker Compose. Node.js на сервере и настройка Nginx не требуются: образ собирает приложение и обслуживает `dist` встроенным Caddy.

```bash
git clone git@github.com:catmenmilota/kinokit.git
cd kinokit
docker compose up -d --build
```

Откройте `http://IP_СЕРВЕРА:3000`. Контейнер работает в фоне и перезапускается вместе с Docker. Для обновления:

```bash
git pull --ff-only
docker compose up -d --build
```

Логи: `docker compose logs -f`. Остановка: `docker compose down`. Если порт 3000 занят, измените левую часть `3000:80` в `compose.yaml`. На ограниченном сетевым экраном сервере разрешите доступ к выбранному порту.

Проекты по-прежнему сохраняются в браузере; контейнер не добавляет серверную базу проектов. Перед сменой адреса экспортируйте `.kinokit`.

## Альтернатива: системный Nginx

Текущая версия KinoKIT — статическое веб-приложение. Node.js нужен для сборки; в работе приложение обслуживает Nginx. API, база проектов на сервере и совместное редактирование пока не реализованы. Проекты сохраняются в браузере пользователя. Перед сменой адреса приложения экспортируйте `.kinokit`: локальное хранилище привязано к origin.

Команды ниже рассчитаны на Ubuntu/Debian, отдельный сервер без других сайтов на стандартном порту 80 и установленный Node.js 22.12+ с npm. Приватный репозиторий клонируется с вашей GitHub-авторизацией.

```bash
git clone git@github.com:catmenmilota/kinokit.git
cd kinokit
npm ci
npm run build

sudo apt update
sudo apt install -y nginx
sudo install -d /var/www/kinokit
sudo cp -a dist/. /var/www/kinokit/
sudo install -m 644 deploy/nginx.conf /etc/nginx/sites-available/kinokit
sudo ln -sfn /etc/nginx/sites-available/kinokit /etc/nginx/sites-enabled/kinokit
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t
sudo systemctl enable --now nginx
sudo systemctl reload nginx
```

Откройте `http://IP_СЕРВЕРА`. Для своего домена замените `server_name _;` в конфигурации на доменное имя и направьте DNS на сервер. Если Nginx уже обслуживает другие сайты, сохраните их конфигурацию и задайте отдельный `server_name` для KinoKIT; отключать их не нужно.

Для обновления в каталоге репозитория:

```bash
git pull --ff-only
npm ci
npm run build
sudo cp -a dist/. /var/www/kinokit/
```

Старые файлы с хешами в `/assets` оставляются доступными для уже открытых вкладок. `index.html` не кешируется надолго, новые assets имеют хеши и кешируются. При изменении конфигурации Nginx выполните `sudo nginx -t` и `sudo systemctl reload nginx`. `npm run preview` не используется как продакшен-сервис.
