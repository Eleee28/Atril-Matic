import { EXPORT_SCHEMA_VERSION } from "./export.js";
import { STATS_METRICS, flattenRuns, getRunName, rowsOfRun, commonRows, mean, ratio, sumOf, getConfigChanges, getConfigChangeIndexes, formatValue, formatDelta } from "./stats-data.js";
import { renderEvolutionChart, renderStatusChart, resizeCharts } from "./stats-charts.js";

let runs = [];

const KPIS = [
	{
		label: "Tests passing",
		value: rows => ratio(rows.filter(row => row.status === "pass").length, rows.length),
		detail: rows => `${rows.filter(row => row.status === "pass").length}/${rows.length} tests`,
		format: "percent",
		higherIsBetter: true,
	},
	{
		label: "Pitch note accuracy",
		value: rows => mean(rows.filter(row => row.type === "pitch-detection").map(row => row.noteAccuracy)),
		format: "percent",
		higherIsBetter: true,
	},
	{
		label: "Pitch F1",
		value: rows => mean(rows.filter(row => row.type === "pitch-detection").map(row => row.f1)),
		format: "percent",
		higherIsBetter: true,
	},
	{
		label: "Audio notes correct",
		value: rows => {
			const audio = rows.filter(row => row.type === "audio-recognition");
			return ratio(sumOf(audio, "notesCorrect"), sumOf(audio, "notesTotal"));
		},
		format: "percent",
		higherIsBetter: true,
	},
	{
		label: "Cursor mean delay",
		value: rows => mean(rows.filter(row => row.type === "score-tracking").map(row => row.meanDelayMs)),
		format: "ms",
		higherIsBetter: false,
	},
]

function initializeStats() {
	const input = document.getElementById("stats-file-input");

	document.getElementById("stats-load-button").addEventListener("click", () => input.click());

	input.addEventListener("change", async () => {
		await loadFiles([...input.files]);
		input.value = "";
	});

	document.getElementById("stats-clear-button").addEventListener("click", () => {
		runs = [];
		showErrors([]);
		render();
	});

	document.getElementById("stats-metric").addEventListener("change", renderDashboard);

	window.addEventListener("resize", resizeCharts);

	render();
}

async function loadFiles(files) {
	const errors = [];

	for (const file of files) {
		try {
			const run = validateExport(JSON.parse(await file.text()));

			if (runs.some(existing => existing.exportedAt === run.exportedAt)) {
				errors.push(`${file.name}: already loaded.`);
				continue;
			}

			runs.push({ ...run, fileName: file.name });
		} catch (error) {
			errors.push(`${file.name}: ${error.message}`);
		}
	}

	runs.sort((a, b) => a.exportedAt.localeCompare(b.exportedAt));

	showErrors(errors);
	render();
}

function validateExport(data) {
	if (data?.schemaVersion !== EXPORT_SCHEMA_VERSION)
		throw new Error(`Unsupported schemaVersion ${data?.schemaVersion}.`);

	if (typeof data.exportedAt !== "string" || Number.isNaN(Date.parse(data.exportedAt)))
		throw new Error("Missing or invalid exportedAt.");

	if (!Array.isArray(data.results))
		throw new Error("Missing results.");

	return data;
}

function showErrors(errors) {
	const container = document.getElementById("stats-errors");

	container.hidden = errors.length === 0;
	container.replaceChildren();

	if (errors.length === 0)
		return;

	const list = document.createElement("ul");

	for (const error of errors) {
		const item = document.createElement("li");
		item.textContent = error;
		list.appendChild(item);
	}

	container.appendChild(list);
}

function render() {
	renderRuns();
	renderDashboard();
}

function renderRuns() {
	const container = document.getElementById("stats-runs");
	const panel = document.getElementById("stats-runs-panel")

	container.replaceChildren();
	panel.hidden = runs.length === 0;

	if (runs.length === 0)
		return;

	const { table, tbody } = createTable(["#", "Exported At", "Label", "Tests", "Pass", "Fail", "Error", "Config"]);
	
	runs.forEach((run, index) => {
		const count = status => run.results.filter(result => result.status === status).length;
		const changed = getConfigChanges(run, runs[index - 1]);

		const configCell = createCell(changed.length > 0 ? `Changed (${changed.length})` : "Same", changed.length > 0 ? "config-changed" : "");
		if (changed.length > 0)
			configCell.title = changed.join("\n");

		const row = document.createElement("tr");

		row.append(
			createCell(String(index + 1)),
			createCell(formatDate(run.exportedAt)),
			createCell(run.label ?? "-"),
			createCell(String(run.results.length)),
			createCell(String(count("pass")), "note-correct"),
			createCell(String(count("fail")), count("fail") > 0 ? "note-wrong" : ""),
			createCell(String(count("error")), count("error") > 0 ? "note-wrong" : ""),
			configCell,
		);

		row.title = run.fileName;

		tbody.appendChild(row);
	});

	container.appendChild(wrapTable(table));
}

function renderDashboard() {
	const dashboard = document.getElementById("stats-dashboard");

	dashboard.hidden = runs.length === 0;

	if (runs.length === 0)
		return;

	const rows = flattenRuns(runs);
	const runNames = runs.map(getRunName);

	renderKpis(rows);
	renderMetricSelect(rows);

	renderEvolutionChart("chart-evolution", {
		rows,
		runNames,
		metricKey: document.getElementById("stats-metric").value,
		configChangeIndexes: getConfigChangeIndexes(runs),
	});

	renderStatusChart("chart-status", { rows, runNames });
}

function renderKpis(rows) {
	const container = document.getElementById("stats-kpis");
	const last = rowsOfRun(rows, runs.length - 1);
	const previous = runs.length > 1 ? rowsOfRun(rows, runs.length - 2) : [];
	const [lastCommon, previousCommon] = commonRows(last, previous);

	container.replaceChildren();

	for (const kpi of KPIS) {
		const value = kpi.value(last);
		const delta = previousCommon.length > 0 
				? difference(kpi.value(lastCommon), kpi.value(previousCommon))
				: null;

		const card = document.createElement("div");
		card.className = "stats-kpi";

		const label = document.createElement("div");
		label.className = "stats-kpi-label";
		label.textContent = kpi.label;

		const number = document.createElement("div");
		number.className = "stats-kpi-value";
		number.textContent = formatValue(value, kpi.format);

		const change = document.createElement("div");
		change.className = `stats-kpi-delta ${getDeltaClass(delta, kpi.higherIsBetter)}`;
		change.textContent = delta === null
					? (kpi.detail ? kpi.detail(last) : "No previous run")
					: `${formatDelta(delta, kpi.format)} vs previous`;

		card.append(label, number, change);
		container.appendChild(card);
	}
}

function renderMetricSelect(rows) {
	const select = document.getElementById("stats-metric");
	const current = select.value;

	const available = STATS_METRICS.filter(metric => rows.some(row => Number.isFinite(row[metric.key])));

	select.replaceChildren(...available.map(metric => {
		const option = document.createElement("option");
		option.value = metric.key;
		option.textContent = metric.label;
		return option;
	}));

	if (available.some(metric => metric.key === current))
		select.value = current;
}

function createTable(titles) {
	const table = document.createElement("table");
	table.className = "results-table";

	const thead = document.createElement("thead");
	const headerRow = document.createElement("tr");

	for (const title of titles) {
		const th = document.createElement("th");
		th.textContent = title;
		headerRow.appendChild(th);
	}

	thead.appendChild(headerRow);

	const tbody = document.createElement("tbody");

	table.append(thead, tbody);
	return { table, tbody };
}

function createCell(text, className) {
	const cell = document.createElement("td");
	cell.textContent = text;

	if (className)
		cell.className = className;

	return cell;
}

function wrapTable(table) {
	const wrapper = document.createElement("div");
	wrapper.className = "table-scroll";
	wrapper.appendChild(table);

	return wrapper;
}

function formatDate(iso) {
	return new Date(iso).toLocaleString();
}

function difference(current, previous) {
	return Number.isFinite(current) && Number.isFinite(previous) ? current - previous : null;
}

function getDeltaClass(delta, higherIsBetter) {
	if (delta === null || Math.abs(delta) < 1e-9)
		return "";
	
	return (delta > 0) === higherIsBetter ? "delta-better" : "delta-worse"; 
}

document.addEventListener("DOMContentLoaded", initializeStats);