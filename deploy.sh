#!/bin/sh
# Runs on the server. Takes the newest main, rebuilds and restarts only this project's containers.
set -eu
main() {
  cd "$(dirname "$0")"
  git pull --ff-only
  sudo docker compose up -d --build --remove-orphans
  for i in 1 2 3 4 5 6 7 8 9 10; do
    sudo docker compose exec -T api node -e "fetch('http://localhost:8080/api/health',{headers:{'x-ftr-token':process.env.ORIGIN_TOKEN}}).then(r=>process.exit(r.ok?0:1),()=>process.exit(1))" && echo "healthy" && return 0
    sleep 3
  done
  echo "the api did not become healthy" >&2; return 1
}
main; exit
