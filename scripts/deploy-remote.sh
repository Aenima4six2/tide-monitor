#!/usr/bin/env bash
set -eu
umask 077
dest=$1
shift
mkdir -p -- "$dest"
cd -- "$dest"
exec 9>.tide-deploy.lock
flock -x 9

if [ -f compose.yaml ]; then
  grep -qx '  tide-monitor:' compose.yaml || { echo 'Destination contains a different Compose app' >&2; exit 1; }
elif [ -n "$(find . -mindepth 1 -maxdepth 1 ! -name .env ! -name .tide-deploy.lock -print -quit)" ]; then
  echo 'Choose an empty directory or an existing Tide Monitor deployment' >&2; exit 1
fi

stage=$(mktemp -d .tide-release.XXXXXXXX)
trap 'rm -rf -- "$stage"' EXIT
tar -xzf - -C "$stage"
# The runtime image runs as an unprivileged user. Normalize only the packaged source.
find "$stage" -mindepth 1 -type f -exec chmod 644 {} +
find "$stage" -mindepth 1 -type d -exec chmod 755 {} +
touch "$stage/.env"

if [ -f .env ]; then cp -- .env "$stage/.env"; fi
for setting do
  key=${setting%%=*}
  sed -i "/^${key}=/d" "$stage/.env"
  printf '\n%s\n' "$setting" >> "$stage/.env"
done

# Resolve the same project name that Compose will use in the destination.
project=$(docker compose --project-directory "$PWD" --env-file "$stage/.env" -f "$stage/compose.yaml" config |
  sed -n 's/^name: //p')
test -n "$project"

docker compose -p "$project" --env-file "$stage/.env" -f "$stage/compose.yaml" build
docker run --rm --network none "$project-tide-monitor" node --input-type=module -e '
  import "./server/storage/database.ts";
  import { readFileSync } from "node:fs";
  readFileSync("dist/index.html");
'

cp -R "$stage"/. .
docker compose up -d --no-build --wait --wait-timeout 120
docker compose ps
