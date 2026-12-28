let SPOTIFY_API; // Globally stores the Spotify API instance
const TARGET_PLAYLIST_NAME = 'True Shuffle'; // The one playlist that every shuffle overwrites
const TARGET_PLAYLIST_MAX_TRACKS = 10_000; // The most tracks Spotify allows in a playlist
const ARE_CREATED_PLAYLISTS_PUBLIC = false; // Determines whether created playlists are public or not by True Shuffle

/**
 * Returns the playlist that shuffles are written to, if it exists.
 * It is remembered by id so that it can be renamed, and found by name on a browser that has not used it yet.
 *
 * @returns {Object=}
 */
function find_target_playlist() {
    const owned = Object.values(SPOTIFY_API._cache.playlists).filter(({ owner }) => owner.me);
    const target_id = localStorage.getItem('target_playlist_id');
    return owned.find(({ id }) => id === target_id) || owned.find(({ name }) => name === TARGET_PLAYLIST_NAME);
}

/**
 * Shows the history controls for the modes that use them, and remembers the selected mode.
 */
function render_mode() {
    const mode = document.getElementById('choose_mode').value;
    localStorage.setItem('shuffle_mode', mode);
    document.getElementById('history_section').style.display = SHUFFLE_MODES[mode].uses_history ? '' : 'none';
}

/**
 * Imports the streaming history files selected by the user.
 */
async function import_history(input) {
    const summary = document.getElementById('history_summary');
    try {
        summary.innerText = 'Importing...';
        await history_import(input.files);
    } catch (error) {
        console.log(error);
        alert(`Failed to import your history. ${error.message}`);
    }
    // Allow the same files to be selected again
    input.value = '';
    ui_render_history_summary(await history_get_summary());
}

/**
 * Shuffles the selected playlist and overwrites the target playlist with the result.
 */
async function shuffle_to_playlist() {
    const source_id = document.getElementById('choose_playlist').value;
    const source = SPOTIFY_API._cache.playlists[source_id];
    const mode = SHUFFLE_MODES[document.getElementById('choose_mode').value];
    if (!source) return alert('Please choose a playlist.');
    localStorage.setItem('source_playlist_id', source_id);
    ui_render_application_message('', false);

    let step = 'retrieve songs from Spotify';
    let writing = false;
    try {
        const options = {
            cache: false,
            on_progress: (progress, total) =>
                ui_render_play_button(`Retrieving Songs... [${Math.min(progress, total)} / ${total}]`, false),
        };
        ui_render_play_button('Retrieving Songs...', false);
        const all =
            source_id === SPOTIFY_API._constants.LIKED_SONGS_PLAYLIST_ID
                ? await SPOTIFY_API.get_liked_tracks(options)
                : await SPOTIFY_API.get_playlist_tracks(source_id, options);

        // Local files, podcast episodes and removed songs cannot be written to a playlist
        const songs = all.filter(({ uri }) => uri?.startsWith('spotify:track:'));
        if (!songs.length) return alert('No songs to shuffle. Please select a different playlist.');

        let get_plays;
        if (mode.uses_history) {
            step = 'read your listening history';
            await history_sync();
            ui_render_history_summary(await history_get_summary());
            get_plays = await history_get_lookup();
        }
        const shuffled = mode.order(songs, get_plays).slice(0, TARGET_PLAYLIST_MAX_TRACKS);

        step = 'create the playlist';
        ui_render_play_button('Saving...', false);
        let target = find_target_playlist();
        if (!target) {
            target = await SPOTIFY_API.create_playlist(TARGET_PLAYLIST_NAME, { public: ARE_CREATED_PLAYLISTS_PUBLIC });
            target.owner.me = true;
            SPOTIFY_API._cache.playlists[target.id] = target;
        }
        localStorage.setItem('target_playlist_id', target.id);

        step = 'save the songs';
        writing = true;
        await SPOTIFY_API.set_playlist_tracks(
            target.id,
            shuffled.map(({ uri }) => uri),
            (progress, total) => ui_render_play_button(`Saving... [${progress} / ${total}]`, false)
        );
        writing = false;

        // The description is only informative, so the shuffle still counts if it cannot be changed
        await SPOTIFY_API.set_playlist_description(
            target.id,
            `${source.name}, ${mode.description}. Shuffled on ${new Date().toLocaleString()}.`
        ).catch((error) => log('ERROR', `Failed to update the description. ${error.message}`));

        ui_render_shuffled_songs(shuffled, get_plays);
        const left_out = songs.length - shuffled.length;
        ui_render_application_message(
            `<strong>${escape_html(target.name)}</strong> now has ${shuffled.length} songs from
            ${escape_html(source.name)}, ${mode.description}.<br>
            ${left_out ? `${left_out} did not fit, as Spotify's limit is ${TARGET_PLAYLIST_MAX_TRACKS}.<br>` : ''}
            Play it with Spotify's own shuffle turned off.`
        );
    } catch (error) {
        console.log(error);
        const partial = writing ? ' The playlist may be incomplete, so shuffle again before playing it.' : '';
        ui_render_application_message(escape_html(`Failed to ${step}. ${error.message}.${partial}`));
    } finally {
        ui_render_play_button('Shuffle', true);
    }
}

/**
 * Begins loading the application with the Spotify user access token.
 */
async function load_application() {
    // Hide the authentication UI & Display the loading UI
    log('APPLICATION', 'Loading application...');
    const loading_message = document.getElementById('loader_message');
    document.getElementById('loader_container').setAttribute('style', '');
    document.getElementById('auth_section').setAttribute('style', 'display: none;');

    // Initialize the Spotify API instance
    let profile;
    try {
        loading_message.innerText = 'Retrieving Your Spotify Profile';
        SPOTIFY_API = await SpotifyAPI(auth_get_access_token());
        profile = await SPOTIFY_API.get_profile(); // This should be cached in the SpotifyAPI instance already
    } catch (error) {
        log('ERROR', 'Failed to retrieve Spotify profile.');
        loading_message.innerText = 'Failed to retrieve Spotify profile. Refresh the page to try again.';
        return console.log(error);
    }

    // Fetch the user's playlists from Spotify
    try {
        // Retrieve the user's playlists along with the total number of liked songs
        loading_message.innerText = 'Retrieving Your Spotify Playlists';
        const [playlists, total_liked_songs] = await Promise.all([
            SPOTIFY_API.get_playlists(),
            SPOTIFY_API.get_liked_tracks({ count: true }),
        ]);

        // Create a dummy playlist for the user's liked songs
        playlists[SPOTIFY_API._constants.LIKED_SONGS_PLAYLIST_ID] = {
            id: SPOTIFY_API._constants.LIKED_SONGS_PLAYLIST_ID,
            type: 'playlist',
            name: 'Your Music / Liked Songs',
            description: 'The songs you liked on Spotify.',
            snapshot_id: total_liked_songs.toString(), // Use the total number of liked songs as the snapshot ID as we don't have a real snapshot ID for the liked songs playlist
            total: total_liked_songs,
            owner: {
                me: true,
            },
        };

        // If the user has no playlists, display an error message
        const target = find_target_playlist();
        const identifiers = Object.keys(playlists).filter((id) => id !== target?.id);
        if (identifiers.length === 0) throw 'No Playlists Found. Please Create Or Like A Playlist On Spotify.';

        // Sort the playlist identifiers based on personalization factors
        identifiers.sort((a, b) => {
            const a_total_tracks = playlists[a].total;
            const a_owned_by_me = playlists[a].owner.me ? 1_000_000 : 0;
            const b_total_tracks = playlists[b].total;
            const b_owned_by_me = playlists[b].owner.me ? 1_000_000 : 0;
            const a_is_liked_songs = a === SPOTIFY_API._constants.LIKED_SONGS_PLAYLIST_ID ? 100_000_000 : 0;
            const b_is_liked_songs = b === SPOTIFY_API._constants.LIKED_SONGS_PLAYLIST_ID ? 100_000_000 : 0;

            // Sort the playlists by decreasing number of tracks
            // Sort playlists owned by the user higher than other playlists
            return (
                b_total_tracks + b_owned_by_me + b_is_liked_songs - (a_total_tracks + a_owned_by_me + a_is_liked_songs)
            );
        });

        // Insert empty spacers between the liked playlist, user's playlists, and followed playlists
        for (let i = 0; i < identifiers.length; i++) {
            // Ensure the current identifier is not a spacer
            if (identifiers[i]) {
                const current = playlists[identifiers[i]];
                const next = playlists[identifiers[i + 1]];

                // Insert a spacer if this is the liked songs playlist
                if (current.id === SPOTIFY_API._constants.LIKED_SONGS_PLAYLIST_ID) identifiers.splice(i + 1, 0, '');

                // Insert a spacer if this is a user playlist and the next playlist is not a user playlist
                if (current.owner.me && (!next || !next.owner.me)) identifiers.splice(i + 1, 0, '');
            }
        }

        // Render the playlist identifiers to HTML for the UI
        const rendered = identifiers.map((id) => {
            // If there is no ID, render an empty spacer
            if (!id) return '<option value="spacer" disabled>    </option>';

            // Render the playlist as an option in the UI selector
            const playlist = playlists[id];
            const playlist_songs = playlist.total;
            const playlist_name = clamp_string(playlist.name || playlist.id || 'Unknown', 25);
            const playlist_author_name = clamp_string(
                playlist.owner.display_name || playlist.owner.id || 'Unknown',
                25
            );
            const playlist_owned_by_me = playlist.owner.me === true;
            return `<option value="${playlist.id}">${escape_html(playlist_name)} - ${playlist_songs} Songs ${
                playlist_owned_by_me ? '(By You)' : `(By ${escape_html(playlist_author_name)})`
            }</option>`;
        });

        // Render the playlists in the UI selector, with the last used one selected
        const choose_playlist = document.getElementById('choose_playlist');
        choose_playlist.innerHTML = rendered.join('\n');
        const last_source = localStorage.getItem('source_playlist_id');
        if (identifiers.includes(last_source)) choose_playlist.value = last_source;
    } catch (error) {
        log('ERROR', 'Failed to retrieve Spotify playlists.');
        loading_message.innerText = 'Failed to retrieve Spotify playlists. Refresh the page to try again.';
        return console.log(error);
    }

    // Render the shuffle modes, with the last used one selected
    const choose_mode = document.getElementById('choose_mode');
    choose_mode.innerHTML = Object.entries(SHUFFLE_MODES)
        .map(([id, { label }]) => `<option value="${id}">${label}</option>`)
        .join('\n');
    const last_mode = localStorage.getItem('shuffle_mode');
    if (SHUFFLE_MODES[last_mode]) choose_mode.value = last_mode;
    render_mode();

    // Log the latest plays on every visit, as Spotify forgets them after 50 more
    history_sync()
        .catch((error) => log('ERROR', `Failed to log the latest plays. ${error.message}`))
        .then(history_get_summary)
        .then(ui_render_history_summary);

    // Update the landing title with a more personalized message
    document.querySelector('.landing-title').innerText = `Welcome, ${profile.display_name}!`;

    // Hide the loading UI & Display the application UI
    document.querySelector('.container').classList.add('authenticated');
    document.getElementById('application_section').setAttribute('style', '');
    document.getElementById('loader_container').setAttribute('style', 'display: none;');
}

function save_client_id() {
    const input = document.getElementById('client_id_input').value.trim();
    if (!input) return alert('Please enter a valid Client ID.');
    auth_set_client_id(input);
    document.getElementById('setup_section').style.display = 'none';
    document.getElementById('auth_section').style.display = '';
}

function forget_app_id() {
    auth_clear_all();
    location.reload();
}

window.addEventListener('load', async () => {
    // Ensure localStorage is available else browser is unsupported
    log('STARTUP', 'Checking for local storage support...');
    if (!local_storage_supported()) return ui_render_connect_button('Unsupported Browser', false);

    // Show the setup screen if no Client ID has been saved yet
    if (!auth_get_client_id()) {
        document.getElementById('setup_section').style.display = '';
        document.getElementById('auth_section').style.display = 'none';
        return;
    }

    // Attempt to parse authorization code from Spotify OAuth callback
    log('STARTUP', 'Parsing authentication connection parameters from Spotify...');
    await auth_parse_connection_parameters();

    // Ask for the permissions that were added since the user last connected
    if (auth_has_outdated_scopes()) {
        log('STARTUP', 'More permissions are needed than last time, redirecting to reconnect...');
        return auth_connect_spotify();
    }

    // Determine if a valid access token is available and load application
    if (auth_get_access_token()) return load_application();

    // Try refreshing silently if we have a stored refresh token
    if (auth_get_refresh_token()) {
        log('STARTUP', 'Attempting silent token refresh...');
        const token = await auth_refresh_access_token();
        if (token) return load_application();
    }

    // If the user has recently connected their account with the application, automatically reconnect with Spotify
    if (auth_has_recently_connected()) {
        log('STARTUP', 'User has recently connected their account with the application, redirecting to reconnect...');
        auth_connect_spotify();
    }
});
