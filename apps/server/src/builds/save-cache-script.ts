import { CACHE_BUILDER, CACHE_PARTS, CACHE_VOLUME } from "./build-script";

export const saveCacheScript = `
set -Eeuo pipefail
trap 'echo "Failed: $BASH_COMMAND"' ERR
started=$(stat -c %Y ~/cache-uploads)
if [ $(($(stat -c %Y ~/image/image.tar) - started)) -lt 90 ]; then
	echo "Fast enough without a new cache"
	exit
fi
prune() { docker buildx prune --builder ${CACHE_BUILDER} --all --force "$@" >/dev/null; }
prune --filter "until=$(($(date +%s) - started))s" --filter 'type!=exec.cachemount'
prune --max-used-space 10gb
docker buildx rm --keep-state ${CACHE_BUILDER} 2>/dev/null
sudo tar --xattrs --xattrs-include='*' --numeric-owner -cf - \\
	-C /var/lib/docker/volumes/${CACHE_VOLUME}/_data . |
	zstd -1 -T0 -q -o ~/cache.tar.zst
split -n ${CACHE_PARTS} -d ~/cache.tar.zst ~/cache-part-
head -n ${CACHE_PARTS} ~/cache-uploads |
	paste -d ' ' <(printf -- '-T %s\\n' ~/cache-part-*) - |
	xargs curl -fsS --parallel --fail-early --retry 3
curl -fsS --retry 3 -T ~/cache-build "$(tail -n 1 ~/cache-uploads)"
echo "Cache saved, $(du -m ~/cache.tar.zst | cut -f1) MB"
`;
