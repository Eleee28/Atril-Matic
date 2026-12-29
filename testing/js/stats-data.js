export function flattenRuns(runs) {
	return runs.flatMap((run, runIndex) => run.results.map(result => ({
		runIndex,
		runName: getRunName(run, runIndex),
		exportedAt: run.exportedAt,
		label: run.label,
		testId: result.id,
		testName: result.name,
		type: result.type,
		status: result.status,
		algorithm: result.config?.pitchAlgorithm?.type ?? null,
		fftSize: result.config?.fftSize ?? null,
		windowFunction: result.config?.windowFunction ?? null,
		...(result.summary ?? {}),
	})));
}

export function getRunName(run, index) {
	const date = new Date(run.exportedAt).toLocaleString(undefined, {
		day: "2-digit",
		month: "2-digit",
		hour: "2-digit",
		minute: "2-digit",
	});

	return `#${index + 1} ${date}${run.label ? ` · ${run.label}` : ""}`;
}

export function rowsOfRun(rows, runIndex) {
	return rows.filter(row => row.runIndex === runIndex);
}

export function commonRows(current, previous) {
	const previousIds = new Set(previous.map(row => row.testId));
	const currentIds = new Set(current.map(row => row.testId));

	return [
		current.filter(row => previousIds.has(row.testId)),
		previous.filter(row => currentIds.has(row.testId)),
	];
}

export function mean(values) {
	const finite = values.filter(Number.isFinite);

	if (finite.length === 0)
		return null;

	return finite.reduce((a, b) => a + b, 0) / finite.length;
}

export function ratio(part, total) {
	return total > 0 ? part / total : null;
}

export function sumOf(rows, key) {
	return rows.reduce((total, row) => total + (Number.isFinite(row[key]) ? row[key] : 0), 0);
}