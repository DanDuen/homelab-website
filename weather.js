// ---------- Configuration ----------
// Coordinates rounded to 2 decimals (~1 km): plenty for a forecast, and
// avoids committing a precise location to a public repo.
const FALLBACK_LATITUDE = 29.98;
const FALLBACK_LONGITUDE = -90.15;
const WEATHER_CACHE_MS = 15 * 60 * 1000;   // 15 minutes, in milliseconds
// Display name for the fixed location (used until we add real location handling)
const FALLBACK_LOCATION_NAME = "Metairie, LA";

// ---------- Fetching ----------
// "async" means this function returns a Promise: a placeholder for a value
// that arrives later (the network is slow, so JS doesn't wait around).
async function fetchWeather(latitude, longitude) {
    // URLSearchParams builds the "?a=1&b=2" part for us and handles
    // escaping, so we don't glue strings together by hand.
    const params = new URLSearchParams({
        latitude: latitude,
        longitude: longitude,
        current: "temperature_2m,weather_code",
        daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max",
        temperature_unit: "fahrenheit",
        timezone: "auto",   // dates and "today" match the location's timezone
        forecast_days: 7
    });

    // "await" pauses THIS function until the request finishes.
    const response = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`);

    // fetch only fails on network errors. A 404 or 500 still "succeeds",
    // so we check the status ourselves and throw to trigger the caller's catch.
    if (!response.ok) {
        throw new Error(`Open-Meteo request failed: ${response.status}`);
    }

    // .json() is also async: it reads the body and parses it into an object.
    return response.json();
}

// ---------- Weather codes ----------
// Open-Meteo returns a number (WMO code) instead of a description. An object
// works as a lookup table: WEATHER_CODES[63] gives { text: "Rain", icon: "🌧️" }.
const WEATHER_CODES = {
    0:  { text: "Clear sky",      icon: "☀️" },
    1:  { text: "Mainly clear",   icon: "🌤️" },
    2:  { text: "Partly cloudy",  icon: "⛅" },
    3:  { text: "Overcast",       icon: "☁️" },
    45: { text: "Fog",            icon: "🌫️" },
    48: { text: "Freezing fog",   icon: "🌫️" },
    51: { text: "Light drizzle",  icon: "🌦️" },
    53: { text: "Drizzle",        icon: "🌦️" },
    55: { text: "Heavy drizzle",  icon: "🌦️" },
    56: { text: "Freezing drizzle", icon: "🌧️" },
    57: { text: "Freezing drizzle", icon: "🌧️" },
    61: { text: "Light rain",     icon: "🌧️" },
    63: { text: "Rain",           icon: "🌧️" },
    65: { text: "Heavy rain",     icon: "🌧️" },
    66: { text: "Freezing rain",  icon: "🌧️" },
    67: { text: "Freezing rain",  icon: "🌧️" },
    71: { text: "Light snow",     icon: "🌨️" },
    73: { text: "Snow",           icon: "🌨️" },
    75: { text: "Heavy snow",     icon: "❄️" },
    77: { text: "Snow grains",    icon: "🌨️" },
    80: { text: "Light showers",  icon: "🌦️" },
    81: { text: "Showers",        icon: "🌦️" },
    82: { text: "Violent showers", icon: "⛈️" },
    85: { text: "Snow showers",   icon: "🌨️" },
    86: { text: "Heavy snow showers", icon: "❄️" },
    95: { text: "Thunderstorm",   icon: "⛈️" },
    96: { text: "Thunderstorm with hail", icon: "⛈️" },
    99: { text: "Thunderstorm with hail", icon: "⛈️" }
};

// "||" means "or use this instead": if the code isn't in the table, we get
// a safe default rather than undefined crashing the page later.
function describeWeatherCode(code) {
    return WEATHER_CODES[code] || { text: "Unknown", icon: "❓" };
}

// ---------- Rendering ----------
// Small helper: make a <div> with a class and text. We'll reuse it for the
// weekly forecast. textContent treats the value as plain text (never HTML),
// which is safer than innerHTML for data we didn't write ourselves.
function makeDiv(className, text) {
    const div = document.createElement("div");
    div.className = className;
    div.textContent = text;
    return div;
}

function renderCurrent(data) {
    const container = document.getElementById("weather");
    const { text, icon } = describeWeatherCode(data.current.weather_code);

    // Math.round: the API gives 48.9, and we want 49.
    const temp = Math.round(data.current.temperature_2m);

    // Index [0] is today in every daily array.
    const high = Math.round(data.daily.temperature_2m_max[0]);
    const low = Math.round(data.daily.temperature_2m_min[0]);
    const rain = data.daily.precipitation_probability_max[0];

    const iconEl = makeDiv("weather-icon", icon);
    // The emoji is decoration; the text below says the same thing, so
    // screen readers should skip it.
    iconEl.setAttribute("aria-hidden", "true");

    // replaceChildren swaps out everything inside (including "Loading...")
    // for the new elements, in one step.
    container.replaceChildren(
        iconEl,
        makeDiv("weather-temp", `${temp}°F`),
        makeDiv("weather-desc", text),
        makeDiv("weather-temps", `High ${high}° / Low ${low}°`),
        makeDiv("weather-rain", `Chance of rain: ${rain}%`)
    );
}

// Turns "2026-12-01" into "Tue". Index 0 is always today.
function formatDayLabel(dateString, index) {
    if (index === 0) {
        return "Today";
    }
    // GOTCHA: new Date("2026-12-01") is read as midnight UTC, which is still
    // the previous evening in Chicago, so the label would be off by one day.
    // Adding a time with no timezone makes JS read it as LOCAL midnight.
    const date = new Date(`${dateString}T00:00:00`);
    return date.toLocaleDateString([], { weekday: "short" });
}

function renderForecast(data) {
    const container = document.getElementById("forecast");
    const daily = data.daily;

    // The daily data is parallel arrays: position i in every array
    // describes the same day. daily.time.map() runs the function once per
    // date and collects the results into a new array of elements.
    const dayElements = daily.time.map((dateString, i) => {
        const { text, icon } = describeWeatherCode(daily.weather_code[i]);
        const high = Math.round(daily.temperature_2m_max[i]);
        const low = Math.round(daily.temperature_2m_min[i]);
        const rain = daily.precipitation_probability_max[i];

        const iconEl = makeDiv("forecast-icon", icon);
        iconEl.setAttribute("aria-hidden", "true");

        // The API can return null for rain chance; show a dash, not "null%".
        const rainText = rain === null ? "–" : `${rain}%`;

        const dayEl = document.createElement("div");
        dayEl.className = "forecast-day";
        // append() adds several children at once, in order.
        dayEl.append(
            makeDiv("forecast-label", formatDayLabel(dateString, i)),
            iconEl,
            makeDiv("forecast-desc", text),
            makeDiv("forecast-temps", `${high}° / ${low}°`),
            makeDiv("forecast-rain", `💧 ${rainText}`)
        );
        return dayEl;
    });

    // "..." (spread) unpacks the array into separate arguments, because
    // replaceChildren wants elements, not an array of them.
    container.replaceChildren(...dayElements);
}

// ---------- Startup ----------
// try/catch: if anything inside fails (network, bad response), the catch
// block runs instead of the page silently staying on "Loading...".
async function loadWeather(latitude, longitude) {
    try {
        const key = `weather:${latitude.toFixed(2)},${longitude.toFixed(2)}`;

        const data = await fetchWithCache(
            key,
            WEATHER_CACHE_MS,
            () => fetchWeather(latitude, longitude)
        );

        renderCurrent(data);
        // The dashboard has no forecast section, so only draw it where it exists.
        if (document.getElementById("forecast")) {
            renderForecast(data);
        }
    } catch (error) {
        console.error("Weather loading error:", error);
        document.getElementById("weather").textContent = "Weather unavailable";
        const forecastEl = document.getElementById("forecast");
        if (forecastEl) {
            forecastEl.textContent = "Forecast unavailable";
        }
    }
}

// ---------- Clock ----------
function updateClock() {
    // A Date object holds the current moment; "new Date()" captures it now.
    const now = new Date();

    // toLocaleTimeString / toLocaleDateString format using the device's own
    // language and clock style (12 or 24 hour), so nothing is hardcoded.
    document.getElementById("clock").textContent = now.toLocaleTimeString();
    document.getElementById("date").textContent = now.toLocaleDateString([], {
        weekday: "long",
        month: "long",
        day: "numeric"
    });
}

// ---------- Startup ----------
document.getElementById("weather-location").textContent = FALLBACK_LOCATION_NAME;
loadWeather(FALLBACK_LATITUDE, FALLBACK_LONGITUDE);

// Draw once immediately so the page doesn't show "Loading..." for a second,
// then setInterval re-runs the function every 1000 ms.
updateClock();
setInterval(updateClock, 1000);