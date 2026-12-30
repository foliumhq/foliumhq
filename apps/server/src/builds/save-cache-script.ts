import { CACHE_BUILDER, CACHE_PARTS, CACHE_VOLUME } from "./build-script";

export const saveCacheScript = `
set -Eeuo pipefail
trap 'echo "Failed: $BASH_COMMAND"' ERR
prune() { docker buildx prune --builder ${CACHE_BUILDER} --all --force "$@" >/dev/null; }
prune --filter "until=$(($(date +%s) - $(stat -c %Y ~/cache-started)))s" --filter 'type!=exec.cachemount'
prune --max-used-space 10gb
docker buildx rm --keep-state ${CACHE_BUILDER} 2>/dev/null
sudo tar --xattrs --xattrs-include='*' --numeric-owner -cf - \\
	-C /var/lib/docker/volumes/${CACHE_VOLUME}/_data . |
	zstd -1 -T0 -q -o ~/cache.tar.zst
split -n ${CACHE_PARTS} -d ~/cache.tar.zst ~/cache-part-
paste -d ' ' <(printf -- '-T %s\\n' ~/cache-part-*) <(echo "$CACHE_UPLOADS") |
	xargs curl -fsS --parallel --fail-early --retry 3
`;
