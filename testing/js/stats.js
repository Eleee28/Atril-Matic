import { EXPORT_SCHEMA_VERSION } from "./export.js";

let runs = [];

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
}

function renderRuns() {
	const container = document.getElementById("stats-runs");

	container.replaceChildren();

	if (runs.length === 0) {
		const empty = document.createElement("p");
		empty.className = "empty-state";
		empty.textContent = "Load one or more exported JSON files.";

		container.appendChild(empty);
		return;
	}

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

function getConfigChanges(run, previous) {
	if (!previous)
		return [];

	const before = new Map(previous.results.map(result => [result.id, JSON.stringify(result.config)]));

	return run.results
			.filter(result => before.has(result.id) && before.get(result.id) !== JSON.stringify(result.config))
			.map(result => result.name);
}

function formatDate(iso) {
	return new Date(iso).toLocaleString();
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

document.addEventListener("DOMContentLoaded", initializeStats);