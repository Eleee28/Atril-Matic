import { getAudioNoteRows, getCursorRows } from "./test-runner.js";
import { getPitchRows } from "./metrics.js";

const MIN_WINDOW_ACCURACY = 0.95;

const results = new Map();

export function updateResult(result) {
	results.set(result.id, result);

	renderResults();
	renderSummary();
}

export function clearResults() {
	results.clear();

	renderResults();
	renderSummary();
}

export function getResults() {
	return [...results.values()];
}

function renderSummary() {
	const completed = [...results.values()].filter(
		(result) => result.status !== "pending" && 
					result.status !== "running"
	);

	const passed = completed.filter(
		(result) => result.status === "pass"
	).length;

	const failed = completed.filter(
		(result) => result.status === "fail"
	).length;

	const errors = completed.filter(
		(result) => result.status === "error"
	).length;

	const duration = completed.reduce(
		(total, result) => total + result.durationMs, 0
	);

	document.getElementById("total-tests").textContent = completed.length;
	document.getElementById("passed-tests").textContent = passed;
	document.getElementById("failed-tests").textContent = failed;
	document.getElementById("error-tests").textContent = errors;
	document.getElementById("tests-duration").textContent = `${duration.toFixed(1)} ms`;
}

function renderResults() {
	const container = document.getElementById("results-list");

	container.replaceChildren();

	if (results.size === 0) {
		const empty = document.createElement("p");
		empty.className = "empty-state";
		empty.textContent = "Run a test to see results.";

		container.appendChild(empty);
		return;
	}

	for (const result of results.values()) {
		container.appendChild(createResultElement(result));
	}
}

function createResultElement(result) {
	const item = document.createElement("div");
	item.className = "result-item";

	const header = document.createElement("div");
	header.className = "result-header";

	const name = document.createElement("span");
	name.className = "result-name";
	name.textContent = result.name;

	const status = document.createElement("span");
	status.className = `status status-${result.status}`;
	status.textContent = result.status.toUpperCase();

	header.append(name, status);

	const details = document.createElement("div");
	details.className = "result-details";

	const duration = document.createElement("p");
	duration.textContent = `Duration: ${result.durationMs.toFixed(1)} ms`;

	details.appendChild(duration);

	if (result.error) {
		const error = document.createElement("p");
		error.textContent = `Error: ${result.error}`;
		details.appendChild(error);
	}

	if (result.type === "pitch-detection" && result.actual?.results) {
		const failedResults = getPitchRows(result).filter(
			item => !item.passed || item.accuracy < MIN_WINDOW_ACCURACY
		);

		const summary = document.createElement("p");
		summary.textContent = `${result.actual.passed}/${result.actual.total} notes recognized correctly`;

		details.appendChild(summary);

		if (failedResults.length > 0) {
			const table = document.createElement("table");
			table.className = "results-table";

			const thead = document.createElement("thead");
			const headerRow = document.createElement("tr");

			for (const title of ["Input Frequency", "Detected Frequency", "Error(cents)", "Expected Note", "Detected Note", "Accuracy"]) {
				const th = document.createElement("th");
				th.textContent = title;
				headerRow.appendChild(th);
			}

			thead.appendChild(headerRow);
			table.appendChild(thead);

			const tbody = document.createElement("tbody");

			for (const item of failedResults) {
				const row = document.createElement("tr");

				const values = [
					`${item.frequency.toFixed(2)} Hz`,

					item.detectedFrequency !== null
						? `${item.detectedFrequency.toFixed(2)} Hz`
						: "-",

					item.errorCents !== null
						? item.errorCents.toFixed(2)
						: "-",
					
					item.expected,
					item.actual ?? "-",
					`${(item.accuracy * 100).toFixed(1)}%`,
				];

				for (const value of values) {
					const cell = document.createElement("td");
					cell.textContent = value;
					row.appendChild(cell);
				}

				tbody.appendChild(row);
			}

			table.appendChild(tbody);
			details.appendChild(table);
		}
	}

	else if (result.type === "audio-recognition" && Array.isArray(result.actual?.notes)) {
		const rows = getAudioNoteRows(result.actual, result.expected);

		const summary = document.createElement("p");
		summary.textContent = `${rows.filter(row => row.passed).length}/${result.expected.notes.length} notes recognized correctly`;
		details.append(summary, createAudioNotesTable(rows));
	}

	else if (result.type === "score-tracking" && Array.isArray(result.actual?.cursor)) {
		const rows = getCursorRows(result.actual, result.expected);
		const checksTime = Array.isArray(result.expected.audioTimes);

		const summary = document.createElement("p");
		summary.textContent = `${rows.filter(row => row.passed).length}/${result.expected.positions.length} cursor positions correct${checksTime ? " and on time" : ""}`;

		const scoreNotes = document.createElement("details");
		const scoreSummary = document.createElement("summary");
		scoreSummary.textContent = `Score notes (${result.actual.scoreNotes.length})`;
		const scoreJson = document.createElement("pre");
		scoreJson.textContent = JSON.stringify(result.actual.scoreNotes, null, 2);
		scoreNotes.append(scoreSummary, scoreJson);

		details.append(summary, createCursorTable(rows, checksTime), scoreNotes);
	}

	else if (result.actual !== null) {
		const expected = document.createElement("pre");
		expected.textContent = `Expected: \n${JSON.stringify(result.expected, null, 2)}`;

		const actual = document.createElement("pre");
		actual.textContent = `Actual: \n${JSON.stringify(result.actual, null, 2)}`;

		details.append(expected, actual);
	}

	item.append(header, details);

	return item;
}

function createAudioNotesTable(rows) {
	const table = document.createElement("table");
	table.className = "results-table";

	const thead = document.createElement("thead");
	const headerRow = document.createElement("tr");

	for (const title of ["Expected Note", "Expected Start", "Expected End", "Detected Note", "Detected Start", "Detected End", "Δ Start", "Δ End"]) {
		const th = document.createElement("th");
		th.textContent = title;
		headerRow.appendChild(th);
	}

	thead.appendChild(headerRow);

	const tbody = document.createElement("tbody");

	for (const row of rows) {
		const tr = document.createElement("tr");

		const values = [
			row.expected?.note ?? "-",
			formatMs(row.expected?.start),
			formatMs(row.expected?.end),
			row.detected?.note ?? "-",
			formatMs(row.detected?.start),
			formatMs(row.detected?.end),
			formatDeltaMs(row.startDiff),
			formatDeltaMs(row.endDiff),
		];

		values.forEach((value, index) => {
			const cell = document.createElement("td");
			cell.textContent = value;

			if (index === 3)
					cell.className = row.passed ? "note-correct" : "note-wrong";

			tr.appendChild(cell);
		});

		tbody.appendChild(tr);
	}

	table.append(thead, tbody);

	return table;
}

function createCursorTable(rows, checksTime) {
	const table = document.createElement("table");
	table.className = "results-table";

	const thead = document.createElement("thead");
	const headerRow = document.createElement("tr");

	const titles = checksTime
		? ["#", "Expected Position", "Detected Position", "Expected Audio Time", "Audio Time", "Delay"]
		: ["#", "Expected Position", "Detected Position", "Audio Time"];

	for (const title of titles) {
		const th = document.createElement("th");
		th.textContent = title;
		headerRow.appendChild(th);
	}

	thead.appendChild(headerRow);

	const tbody = document.createElement("tbody");

	rows.forEach((row, index) => {
		const tr = document.createElement("tr");

		const cells = [
			{ value: String(index + 1) },
			{ value: formatMs(row.expected) },
			{ value: formatMs(row.detected), className: row.positionMatches ? "note-correct" : "note-wrong" },
		];

		if (checksTime)
			cells.push({ value: formatMs(row.expectedAudioTime) });

		cells.push({ value: formatMs(row.atMs) });

		if (checksTime)
			cells.push({ value: formatDeltaMs(row.delayMs), className: row.onTime ? "note-correct" : "note-wrong" });

		for (const { value, className } of cells) {
			const cell = document.createElement("td");
			cell.textContent = value;

			if (className)
				cell.className = className;

			tr.appendChild(cell);
		}

		tbody.appendChild(tr);
	});

	table.append(thead, tbody);

	return table;
}

function formatMs(value) {
	return Number.isFinite(value) ? `${value} ms` : "-";
}

function formatDeltaMs(value) {
	if (!Number.isFinite(value))
		return "-";
	return `${value > 0 ? "+" : ""}${value} ms`;
}