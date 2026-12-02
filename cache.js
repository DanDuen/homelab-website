// Shared cache helper for any page that calls an API.
// Stores { savedAt, data } in localStorage under a prefixed key.
const CACHE_PREFIX = "homelab-cache:";

// Returns the saved data if it's younger than maxAgeMs, otherwise null.
function getCached(key, maxAgeMs) {
    // localStorage can throw (blocked storage, private mode), and JSON.parse
    // throws on corrupted text. A broken cache should never break the page,
    // so any failure just counts as "nothing cached".
    try {
        const raw = localStorage.getItem(CACHE_PREFIX + key);
        if (raw === null) {
            return null;
        }
        const entry = JSON.parse(raw);
        // Date.now() is milliseconds since 1970, so subtracting gives age in ms.
        if (Date.now() - entry.savedAt > maxAgeMs) {
            return null;
        }
        return entry.data;
    } catch (error) {
        return null;
    }
}

// localStorage only stores strings, so JSON.stringify turns the object into text.
function setCached(key, data) {
    try {
        localStorage.setItem(
            CACHE_PREFIX + key,
            JSON.stringify({ savedAt: Date.now(), data: data })
        );
    } catch (error) {
        // Storage full or blocked: warn and carry on without caching.
        console.warn("Could not save to cache:", error);
    }
}

// The function pages will actually call. "fetcher" is a function that does the
// real network request, so it only runs when the cache has nothing fresh.
async function fetchWithCache(key, maxAgeMs, fetcher) {
    const cached = getCached(key, maxAgeMs);
    if (cached !== null) {
        return cached;
    }
    const fresh = await fetcher();
    setCached(key, fresh);
    return fresh;
}