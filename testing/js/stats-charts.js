import { STATS_METRICS, formatValue } from "./stats-data.js";

const charts = new Map();

export function resizeCharts() {
	for (const chart of charts.values())
		chart.resize();
}

export function renderEvolutionChart(elementId, { rows, runNames, metricKey, configChangeIndexes }) {
	const metric = STATS_METRICS.find(item => item.key === metricKey) ?? STATS_METRICS[0];

	const series = getTestsWithMetric(rows, metric.key).map(test => ({
		name: test.name,
		type: "line",
		smooth: true,
		symbolSize: 7,
		connectNulls: false,
		data: runNames.map((_, runIndex) => {
			const row = rows.find(item => item.runIndex === runIndex && item.testId === test.id);
			return Number.isFinite(row?.[metric.key]) ? row[metric.key] : null;
		}),
	}));

	if (series.length > 0 && configChangeIndexes.length > 0)
		series.push(configChangeSeries(runNames, configChangeIndexes));

	const option = {
		...baseOption(),
		tooltip: {
			trigger: "axis",
			valueFormatter: value => formatValue(value, metric.format),
		},
		legend: { ...legend(), type: "scroll" },
		xAxis: categoryAxis(runNames),
		yAxis: valueAxis(metric.format),
		series,
	};

	if (series.length === 0)
		option.title = emptyTitle("Nodata for this metric");

	getChart(elementId).setOption(option, true);
}

export function renderStatusChart(elementId, { rows, runNames }) {
	const statuses = [
		["pass", "PASS", "--success"],
		["fail", "FAIL", "--error"],
		["error", "ERROR", "--warning"],
	];

	getChart(elementId).setOption({
		...baseOption(),
		tooltip: { trigger: "axis" },
		legend: legend(),
		xAxis: categoryAxis(runNames),
		yAxis: { ...valueAxis("count"), minInterval: 1 },
		series: statuses.map(([status, name, color]) => ({
			name,
			type: "bar",
			stack: "status",
			itemStyle: { color: cssVar(color) },
			data: runNames.map((_, runIndex) =>
					rows.filter(row => row.runIndex === runIndex && row.status === status).length
			),
		})),
	}, true);
}

function getTestsWithMetric(rows, key) {
	const tests = new Map();

	for (const row of rows) {
		if (Number.isFinite(row[key]) && !tests.has(row.testId))
			tests.set(row.testId, { id: row.testId, name: row.testName });
	}

	return [...tests.values()];
}

function configChangeSeries(runNames, indexes) {
	return {
		name: "Config changed",
		type: "line",
		data: [],
		itemStyle: { color: cssVar("--warning") },
		markLine: {
			symbol: "none",
			silent: true,
			label: { show: false },
			lineStyle: { color: cssVar("--warning"), type: "dashed" },
			data: indexes.map(index => ({ xAxis: runNames[index] })),
		},
	};
}

function getChart(elementId) {
	let chart = charts.get(elementId);

	if (!chart) {
		chart = echarts.init(document.getElementById(elementId)); // https://echarts.apache.org/handbook/en/concepts/chart-size
		charts.set(elementId, chart);
	}

	return chart;
}

function cssVar(name) {
	return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

function baseOption() {
	return {
		textStyle: {
			color: cssVar("--text"),
			fontFamily: getComputedStyle(document.body).fontFamily,
		},
		grid: { left: 12, right: 16, top: 40, bottom: 12, containLabel: true },
	};
}

function legend() {
	return { top: 0, textStyle: { color: cssVar("--text") } };
}

function categoryAxis(names) {
	return {
		type: "category",
		data: names,
		axisLabel: { color: cssVar("--text-muted"), rotate: 20, fontSize: 11 },
		axisLine: { lineStyle: { color: cssVar("--border") } },
	};
}

function valueAxis(format) {
	return {
		type: "value",
		...(format === "percent" ? { min: 0, max: 1 } : {}),
		axisLabel: {
			color: cssVar("--text-muted"),
			formatter: value => format === "count" ? value : formatValue(value, format),
		},
		splitLine: { lineStyle: { color: cssVar("--border") } },
	};
}

function emptyTitle(text) {
	return {
		text,
		left: "center",
		top: "middle",
		textStyle: { color: cssVar("--text-muted"), fontSize: 13, fontWeight: "normal" },
	};
}