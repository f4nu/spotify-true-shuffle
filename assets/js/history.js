// Spotify only counts a stream after 30 seconds, so shorter plays in an export are treated as skips
const HISTORY_MIN_MS_PLAYED = 30 * 1000;

// "imported" is replaced by each import, "logged" collects what Spotify reports as recently played
const HISTORY_DB = new Dexie('true_shuffle_history');
HISTORY_DB.version(1).stores({
    imported: 'key',
    logged: 'played_at',
    meta: 'name',
});

/**
 * The same song often has several Spotify ids, so plays are also matched by title and main artist.
 */
function history_name_key(name, artist) {
    return `${name}|${artist}`.toLowerCase();
}

function history_add_play(plays, key, played_at, count = 1) {
    const entry = plays.get(key) || { count: 0, last: 0 };
    entry.count += count;
    entry.last = Math.max(entry.last, played_at);
    plays.set(key, entry);
}

/**
 * Replaces the imported history with the contents of Spotify's streaming history files.
 * Reads both the extended export and the one that covers the last year.
 *
 * @param {FileList|Array<File>} files
 * @returns {Promise<{plays: Number, until: Number}>}
 */
async function history_import(files) {
    const plays = new Map();
    let total = 0;
    let until = 0;
    for (const file of files) {
        let rows;
        try {
            rows = JSON.parse(await file.text());
        } catch {
            throw new Error(`${file.name} is not a JSON file. Unzip the export and pick the files inside it.`);
        }
        if (!Array.isArray(rows)) continue;

        for (const row of rows) {
            const name = row.master_metadata_track_name ?? row.trackName;
            const artist = row.master_metadata_album_artist_name ?? row.artistName;
            // The one year export writes "2024-03-01 18:05", in UTC
            const played_at = Date.parse(row.ts ?? `${row.endTime?.replace(' ', 'T')}Z`);
            if (!name || !artist || !played_at) continue;

            // Skips do not count as plays, but they still say how far the export reaches
            until = Math.max(until, played_at);
            if ((row.ms_played ?? row.msPlayed) < HISTORY_MIN_MS_PLAYED) continue;

            total++;
            history_add_play(plays, history_name_key(name, artist), played_at);
            if (row.spotify_track_uri) history_add_play(plays, row.spotify_track_uri, played_at);
        }
    }
    if (!total) throw new Error('No plays found. Pick the Streaming_History_Audio_*.json files from the export.');

    await HISTORY_DB.transaction('rw', HISTORY_DB.imported, HISTORY_DB.meta, async () => {
        await HISTORY_DB.imported.clear();
        await HISTORY_DB.imported.bulkPut([...plays].map(([key, entry]) => ({ key, ...entry })));
        await HISTORY_DB.meta.put({ name: 'import', plays: total, until });
    });
    return { plays: total, until };
}

/**
 * Stores the plays Spotify still remembers. It only returns the latest 50, so anything older is lost
 * unless the app was opened in between or an export covers it.
 */
async function history_sync() {
    const items = await SPOTIFY_API.get_recently_played();
    await HISTORY_DB.logged.bulkPut(
        items
            .filter(({ track }) => track?.uri)
            .map(({ track, played_at }) => ({
                played_at: Date.parse(played_at),
                uri: track.uri,
                name_key: history_name_key(track.name, track.artists?.[0]?.name),
            }))
    );
}

/**
 * Describes the stored history, for display.
 *
 * @returns {Promise<{imported: Object=, logged: Number}>}
 */
async function history_get_summary() {
    return { imported: await HISTORY_DB.meta.get('import'), logged: await HISTORY_DB.logged.count() };
}

/**
 * Loads the history and returns a function that gives a track's number of plays and last play.
 *
 * @returns {Promise<Function>}
 */
async function history_get_lookup() {
    const plays = new Map();
    const { until = 0 } = (await HISTORY_DB.meta.get('import')) || {};
    await HISTORY_DB.imported.each(({ key, count, last }) => plays.set(key, { count, last }));

    // Logged plays that the import covers too must not count twice
    await HISTORY_DB.logged
        .where('played_at')
        .above(until)
        .each(({ played_at, uri, name_key }) => {
            history_add_play(plays, uri, played_at);
            history_add_play(plays, name_key, played_at);
        });

    // The name entry normally includes the plays of the uri entry, so take the larger one instead of adding them
    const none = { count: 0, last: 0 };
    return ({ uri, name, artists }) => {
        const by_uri = plays.get(uri) || none;
        const by_name = plays.get(history_name_key(name, artists?.[0])) || none;
        return { count: Math.max(by_uri.count, by_name.count), last: Math.max(by_uri.last, by_name.last) };
    };
}
