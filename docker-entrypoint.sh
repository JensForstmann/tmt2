#!/bin/sh
# Entrypoint of the docker image: the container starts as root, but TMT runs as an unprivileged user
# (environment variables PUID and PGID). The storage folder must belong to this user: docker creates
# it as root, and up to 2.9.1 TMT itself was running as root.
# Skipped with PUID=0 (TMT runs as root), or if the container is started as another user (`user:`).
set -e

PUID="${PUID:-1000}"
PGID="${PGID:-1000}"

if [ "$(id -u)" = 0 ] && [ "$PUID" != 0 ]; then
	storage="${TMT_STORAGE_FOLDER:-storage}"
	mkdir -p "$storage"
	# slash at the end: also works if the folder is a symbolic link
	if ! find "$storage/" \( ! -uid "$PUID" -o ! -gid "$PGID" \) -exec chown -h "$PUID:$PGID" {} +; then
		echo "Cannot change the owner of the storage folder '$storage' to $PUID:$PGID." >&2
		echo "Set PUID=0 to run TMT as root without changing the owner." >&2
		exit 1
	fi
	exec setpriv --reuid "$PUID" --regid "$PGID" --clear-groups "$@"
fi

exec "$@"
