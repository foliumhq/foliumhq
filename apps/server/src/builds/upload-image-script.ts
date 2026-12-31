export const IMAGE_PARTS = 32;

export const uploadImageScript = `
set -Eeuo pipefail
trap 'echo "Failed: $BASH_COMMAND"' ERR
parts=$(mktemp -d)
part_size=$(($(stat -c %s ~/image/image.tar) / ${IMAGE_PARTS} + 1))
smallest=$((8 * 1024 * 1024))
split -b $((part_size > smallest ? part_size : smallest)) -d -a 2 ~/image/image.tar "$parts/part-"
number=0
while read -r link; do
	file=$(printf '%s/part-%02d' "$parts" $number)
	[ -f "$file" ] || break
	number=$((number + 1))
	[ $number = 1 ] || echo next
	printf '%s\\n' "url = \\"$link\\"" "upload-file = \\"$file\\"" \\
		"dump-header = \\"$(printf '%s/headers-%02d' "$parts" $number)\\"" \\
		fail "retry = 5" retry-all-errors "speed-limit = 1000" "speed-time = 15"
done <<<"$PART_LINKS" >"$parts/uploads"
curl -sS --parallel --parallel-immediate --parallel-max ${IMAGE_PARTS} --fail-early -K "$parts/uploads"
{
	echo "<CompleteMultipartUpload>"
	for ((part = 1; part <= number; part++)); do
		etag=$(sed -nE 's/^etag: *([^\\r]*)\\r?$/\\1/Ip' "$(printf '%s/headers-%02d' "$parts" $part)" | tail -1)
		echo "<Part><PartNumber>$part</PartNumber><ETag>$etag</ETag></Part>"
	done
	echo "</CompleteMultipartUpload>"
} | curl -fsS --retry 5 --retry-all-errors --data-binary @- "$FINISH_LINK" | grep CompleteMultipartUploadResult >/dev/null
`;
