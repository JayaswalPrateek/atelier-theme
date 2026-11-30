// Counts added and removed lines between two texts, the way `git diff --numstat`
// does: a changed line counts as one removed plus one added.
//
// Myers' algorithm gives the length D of the shortest edit script. Since every
// edit is one insert or one delete, and the line counts differ by
// (inserts - deletes), D is enough to get both numbers.

const MAX_EDITS = 5000; // past this, give up rather than stall the extension host

function splitLines(text) {
	return text.split(/\r\n|\r|\n/);
}

/** @returns {{added: number, removed: number} | undefined} undefined if too different to count quickly */
function countLineChanges(oldText, newText) {
	const a = splitLines(oldText);
	const b = splitLines(newText);

	// Common prefix and suffix cost nothing; most edits are small and local.
	let start = 0;
	while (start < a.length && start < b.length && a[start] === b[start]) start++;
	let endA = a.length;
	let endB = b.length;
	while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
		endA--;
		endB--;
	}

	// Compare lines as numbers.
	const ids = new Map();
	const id = (line) => {
		let v = ids.get(line);
		if (v === undefined) ids.set(line, (v = ids.size));
		return v;
	};
	const x = a.slice(start, endA).map(id);
	const y = b.slice(start, endB).map(id);
	const n = x.length;
	const m = y.length;
	if (n === 0 || m === 0) return { added: m, removed: n };

	const d = editDistance(x, y);
	if (d === undefined) return undefined;
	return { added: (d + m - n) / 2, removed: (d - m + n) / 2 };
}

function editDistance(x, y) {
	const n = x.length;
	const m = y.length;
	const max = Math.min(n + m, MAX_EDITS);
	const offset = max + 1;
	const v = new Int32Array(2 * max + 3);
	for (let d = 0; d <= max; d++) {
		for (let k = -d; k <= d; k += 2) {
			let i =
				k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1])
					? v[offset + k + 1]
					: v[offset + k - 1] + 1;
			let j = i - k;
			while (i < n && j < m && x[i] === y[j]) {
				i++;
				j++;
			}
			v[offset + k] = i;
			if (i >= n && j >= m) return d;
		}
	}
	return undefined;
}

module.exports = { countLineChanges };
