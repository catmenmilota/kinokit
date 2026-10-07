#!/usr/bin/env bash
# Запуск этого скрипта явно запускает обновление и Docker-сборку.
set -Eeuo pipefail
trap 'printf "Ошибка обновления, строка %s. Проверьте вывод выше.\n" "$LINENO" >&2' ERR
fail() { printf '%s\n' "$*" >&2; exit 1; }
for tool in git docker flock; do
  command -v "$tool" >/dev/null || fail "Не найден $tool. Установите его перед обновлением."
done
script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
cd -- "${1:-$script_dir}"
repo_root="$(git rev-parse --show-toplevel)"
cd -- "$repo_root"
git_dir="$(git rev-parse --absolute-git-dir)"
exec 9>"$git_dir/kinokit-update.lock"
flock -n 9 || fail 'Обновление этого репозитория уже выполняется.'
docker compose version >/dev/null
docker info >/dev/null
[[ -z "$(git status --porcelain)" ]] || fail 'Есть незакоммиченные изменения. Сохраните их в Git или перенесите настройки вне репозитория; обновление отменено.'
git symbolic-ref --quiet HEAD >/dev/null || fail 'Выберите ветку Git перед обновлением.'
git rev-parse --verify '@{upstream}' >/dev/null 2>&1 || fail 'У текущей ветки нет upstream. Настройте её отслеживание в Git.'
# COMPOSE_PROJECT_NAME должен совпадать со значением при прежнем запуске.
# Пользовательский compose-файл можно хранить вне репозитория.
compose_file="${KINOKIT_COMPOSE_FILE:-$repo_root/compose.yaml}"
compose=(docker compose -f "$compose_file")
services=(collaboration kinokit)
"${compose[@]}" config --quiet
old_container_output="$("${compose[@]}" ps --all --quiet "${services[@]}")"
declare -A old_containers=() old_images=() new_containers=() new_images=()
while IFS= read -r container; do
  [[ -n "$container" ]] || continue
  old_containers["$container"]=1
  image="$(docker container inspect --format '{{.Image}}' "$container")"
  old_images["$image"]=1
done <<< "$old_container_output"
# Существующий образ учитывается и при уже удалённом контейнере.
old_image_names="$("${compose[@]}" config --images "${services[@]}")"
while IFS= read -r name; do
  [[ -n "$name" ]] || continue
  if image="$(docker image inspect --format '{{.Id}}' "$name" 2>/dev/null)"; then
    old_images["$image"]=1
  fi
done <<< "$old_image_names"
printf 'Синхронизация локальной копии…\n'
git pull --ff-only
revision="$(git rev-parse HEAD)"
"${compose[@]}" config --quiet
printf 'Сборка нового образа KinoKIT…\n'
build_options=(--pull --build-arg "KINOKIT_REVISION=$revision")
case "${KINOKIT_NO_CACHE:-0}" in
  0) ;;
  1) build_options+=(--no-cache) ;;
  *) fail 'KINOKIT_NO_CACHE должен быть 0 или 1.' ;;
esac
"${compose[@]}" build "${build_options[@]}" "${services[@]}"
printf 'Пересоздание контейнера…\n'
"${compose[@]}" up --detach --no-build --no-deps --force-recreate "${services[@]}"
new_container_output="$("${compose[@]}" ps --all --quiet "${services[@]}")"
[[ -n "$new_container_output" ]] || fail 'Compose не создал контейнер KinoKIT.'
while IFS= read -r container; do
  [[ -n "$container" ]] || continue
  new_containers["$container"]=1
  image="$(docker container inspect --format '{{.Image}}' "$container")"
  new_images["$image"]=1
  image_revision="$(docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$image")"
  [[ "$image_revision" == "$revision" ]] || fail "Контейнер $container использует образ другого коммита: $image_revision (ожидался $revision)."
  state="$(docker container inspect --format '{{.State.Status}}' "$container")"
  [[ "$state" == running ]] || fail "Контейнер $container имеет состояние $state. Выполните docker compose logs kinokit."
done <<< "$new_container_output"
# Compose заменяет обычные контейнеры; очищаем оставшиеся прежние контейнеры сервиса.
for container in "${!old_containers[@]}"; do
  [[ -z "${new_containers[$container]+present}" ]] || continue
  if docker container inspect "$container" >/dev/null 2>&1; then
    docker container rm --force "$container"
  fi
done
printf 'Удаление прежних образов KinoKIT…\n'
for image in "${!old_images[@]}"; do
  [[ -z "${new_images[$image]+present}" ]] || continue
  if docker image inspect "$image" >/dev/null 2>&1; then
    if ! docker image rm "$image"; then
      printf 'Образ %s оставлен: Docker отказал в удалении (например, он используется другим контейнером).\n' "$image" >&2
    fi
  fi
done
printf 'Обновлено до %s. Контейнер запущен.\n' "$(git rev-parse --short HEAD)"
printf 'Коммит образа: %s. Сверьте его с /version.json по адресу приложения.\n' "$revision"
"${compose[@]}" ps "${services[@]}"
