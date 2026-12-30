import { METRICS } from "./metrics.js";

export const STATS_METRICS = [
	{ key: "correctRatio", label: "Correct notes / positions", format: "percent", higherIsBetter: true },
	...METRICS.map(metric => ({
		key: metric.key,
		label: `Pitch · ${metric.label}`,
		format: metric.format,
		higherIsBetter: metric.higherIsBetter,
	})),
	{ key: "meanAbsStartDiffMs", label: "Audio · Mean |Δ start|", format: "ms", higherIsBetter: false },
	{ key: "meanAbsEndDiffMs", label: "Audio · Mean |Δ end|", format: "ms", higherIsBetter: false },
	{ key: "meanDelayMs", label: "Tracking · Mean delay", format: "ms", higherIsBetter: false },
	{ key: "maxDelayMs", label: "Tracking · Max delay", format: "ms", higherIsBetter: false },
];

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
		correctRatio: ratio(
			result.summary?.notesCorrect ?? result.summary?.positionsCorrect,
			result.summary?.notesTotal ?? result.summary?.positionsTotal
		),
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

export function getConfigChanges(run, previous) {
	if (!previous)
		return [];

	const before = new Map(previous.results.map(result => [result.id, JSON.stringify(result.config)]));

	return run.results
			.filter(result => before.has(result.id) && before.get(result.id) !== JSON.stringify(result.config))
			.map(result => result.name);
}

export function getConfigChangeIndexes(runs) {
	return runs
			.map((run, index) => getConfigChanges(run, runs[index - 1]).length > 0 ? index : null)
			.filter(index => index !== null);
}

export function formatValue(value, format) {
	if (!Number.isFinite(value))
		return "-";

	if (format === "percent")
		return `${(value * 100).toFixed(1)}%`;

	if (format === "ms")
		return `${Math.round(value)} ms`;

	if (format === "cents")
		return `${value.toFixed(1)} cents`;

	return value.toFixed(2);
}

export function formatDelta(delta, format) {
	const sign = delta > 0 ? "+" : "";

	if (format === "percent")
		return `${sign}${(delta * 100).toFixed(1)} pp`;

	if (format === "ms")
		return `${sign}${Math.round(delta)} ms`;

	if (format === "cents")
		return `${sign}${delta.toFixed(1)} cents`;

	return `${sign}${delta.toFixed(2)}`;
}