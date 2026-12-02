// ---------- Configuration ----------
// Your own Flask API. Once HTTPS is set up, this will need to move behind
// NGINX Proxy Manager, because an HTTPS page can't call plain-HTTP URLs.
const PROJECTS_API_BASE = "http://192.168.2.64:5050";
const PROJECTS_REFRESH_MS = 2 * 60 * 1000;   // 2 minutes

// ---------- Clock ----------
// Same function as weather.js. We'll share it once there are three pages.
function updateClock() {
    const now = new Date();
    document.getElementById("clock").textContent = now.toLocaleTimeString();
    document.getElementById("date").textContent = now.toLocaleDateString([], {
        weekday: "long",
        month: "long",
        day: "numeric"
    });
}

// ---------- Projects panel ----------
// Builds one labelled group, e.g. "Professional" followed by its projects.
function makeProjectGroup(label, projects) {
    const group = document.createElement("div");
    group.className = "project-group";
    group.append(makeDiv("project-group-label", label));

    if (projects.length === 0) {
        group.append(makeDiv("no-events", "Nothing in progress"));
    } else {
        // forEach runs the function once per project; "p" is one project.
        projects.forEach((p) => group.append(makeDiv("project-item", p.title)));
    }
    return group;
}

async function loadProjects() {
    const container = document.getElementById("projects-inprogress");
    try {
        const response = await fetch(`${PROJECTS_API_BASE}/projects`);
        if (!response.ok) {
            throw new Error(`Projects API failed: ${response.status}`);
        }
        const allProjects = await response.json();

        // filter keeps only the items where the function returns true.
        const inProgress = allProjects.filter(
            (p) => p.column === "in-progress" && !p.archived
        );
        const professional = inProgress.filter((p) => p.category === "professional");
        const personal = inProgress.filter((p) => p.category === "personal");

        container.replaceChildren(
            makeProjectGroup("Professional", professional),
            makeProjectGroup("Personal", personal)
        );
    } catch (error) {
        console.error("Projects loading error:", error);
        container.textContent = "Projects unavailable";
    }
}

// ---------- Quotes panel ----------
// The quotes are loaded once into this list, then reused for each rotation,
// so rotating costs no network requests.
let quotesList = [];

function showRandomQuote() {
    const container = document.getElementById("quote-display");

    if (quotesList.length === 0) {
        container.textContent = "No quotes available";
        return;
    }

    // Math.random() gives 0 up to (not including) 1. Multiplying by the list
    // length and rounding DOWN with Math.floor gives a valid index, 0 to length-1.
    const chosen = quotesList[Math.floor(Math.random() * quotesList.length)];

    // makeDiv uses textContent, so a quote containing "<" or "&" shows as
    // typed instead of being read as HTML.
    container.replaceChildren(
        makeDiv("quote-text", `"${chosen.quote}"`),
        makeDiv("quote-author", `— ${chosen.author}`)
    );
}

async function loadQuotes() {
    try {
        const response = await fetch("quotes.json");
        if (!response.ok) {
            throw new Error(`quotes.json failed: ${response.status}`);
        }
        quotesList = await response.json();
    } catch (error) {
        console.error("Quotes loading error:", error);
        quotesList = [];   // showRandomQuote then displays the fallback message
    }
    showRandomQuote();
}

// ---------- Tech news: Hacker News ----------
const HN_API = "https://hacker-news.firebaseio.com/v0";
const NEWS_COUNT = 10;
const NEWS_CACHE_MS = 15 * 60 * 1000;   // 15 minutes

// Links come from outside, so only allow http(s). A "javascript:..." link
// would run code when clicked. new URL() throws on garbage, hence try/catch.
function safeUrl(url, fallback) {
    try {
        const parsed = new URL(url);
        return (parsed.protocol === "https:" || parsed.protocol === "http:")
            ? parsed.href
            : fallback;
    } catch (error) {
        return fallback;
    }
}

// Fetches the top story IDs, then each story, and returns only the fields we
// show. We cache THIS small result, not the 11 raw responses.
async function fetchHackerNews() {
    const idsResponse = await fetch(`${HN_API}/topstories.json`);
    if (!idsResponse.ok) {
        throw new Error(`Hacker News list failed: ${idsResponse.status}`);
    }
    const ids = await idsResponse.json();

    // .slice(0, 10) takes the first ten IDs. .map() starts one request per ID,
    // all at once, and gives back an array of Promises. Promise.all waits for
    // every one to finish, so 10 requests take about as long as 1.
    // Downside: if any single request fails, the whole panel fails.
    const items = await Promise.all(
        ids.slice(0, NEWS_COUNT).map(async (id) => {
            const response = await fetch(`${HN_API}/item/${id}.json`);
            if (!response.ok) {
                throw new Error(`Hacker News item ${id} failed: ${response.status}`);
            }
            return response.json();
        })
    );

    return items
        .filter((item) => item && item.title)   // deleted items come back as null
        .map((item) => ({
            title: item.title,
            // "Ask HN" posts have no url, so link to the HN discussion page.
            url: safeUrl(item.url, `https://news.ycombinator.com/item?id=${item.id}`),
            meta: `▲ ${item.score}`
        }));
}

function makeNewsItem(story) {
    const link = document.createElement("a");
    link.href = story.url;
    link.textContent = story.title;
    link.target = "_blank";
    // noopener: the new tab can't reach back and control this one.
    link.rel = "noopener noreferrer";

    const item = document.createElement("div");
    item.className = "news-item";
    item.append(link, makeDiv("news-meta", story.meta));
    return item;
}

// ---------- Tech news: dev.to ----------
const DEVTO_API = "https://dev.to/api/articles";

async function fetchDevTo() {
    // top=1: the most popular articles of the last 1 day.
    const response = await fetch(`${DEVTO_API}?top=1&per_page=${NEWS_COUNT}`);
    if (!response.ok) {
        throw new Error(`dev.to request failed: ${response.status}`);
    }
    const articles = await response.json();

    // Same output shape as fetchHackerNews: { title, url, meta }.
    // That's what lets one render function handle every source.
    return articles.map((article) => ({
        title: article.title,
        url: safeUrl(article.url, "https://dev.to"),
        meta: `♥ ${article.public_reactions_count}`
    }));
}

// ---------- Tech news: loading ----------
// One function for every source. Each call has its own try/catch, so one
// source being down never blanks the other.
async function loadNewsSource(containerId, label, cacheKey, fetcher) {
    const container = document.getElementById(containerId);
    try {
        const stories = await fetchWithCache(cacheKey, NEWS_CACHE_MS, fetcher);
        const heading = document.createElement("h3");
        heading.textContent = label;
        container.replaceChildren(heading, ...stories.map(makeNewsItem));
    } catch (error) {
        console.error(`${label} loading error:`, error);
        container.textContent = `${label} unavailable`;
    }
}

function loadAllNews() {
    loadNewsSource("news-hackernews", "Hacker News", "news:hackernews", fetchHackerNews);
    loadNewsSource("news-devto", "dev.to", "news:devto", fetchDevTo);
}

// ---------- Startup ----------
updateClock();
setInterval(updateClock, 1000);

loadQuotes();
// A new quote every 60 seconds, picked from the list already in memory.
setInterval(showRandomQuote, 60 * 1000);

loadProjects();
// No cache here on purpose: it's your own API, it's cheap to call, and you
// want changes from the Kanban board to show up quickly.
setInterval(loadProjects, PROJECTS_REFRESH_MS);

loadAllNews();
setInterval(loadAllNews, NEWS_CACHE_MS);