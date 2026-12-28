/**
 * Renders the connect button on the landing page with the specified tag and enabled.
 *
 * @param {String} tag
 * @param {Boolean} enabled
 */
function ui_render_connect_button(tag, enabled) {
    const button = document.getElementById('connect_button');
    const classes = button.getAttribute('class');
    button.innerText = tag;
    button.setAttribute('class', `${classes} ${enabled ? '' : 'disabled'}`);
}

/**
 * Renders the shuffle button in the main application with the specified tag and enabled.
 *
 * @param {String} tag
 * @param {Boolean} enabled
 */
function ui_render_play_button(tag, enabled = true) {
    const button = document.getElementById('play_button');
    button.innerText = tag;
    button.disabled = !enabled;
    button.classList[enabled ? 'remove' : 'add']('disabled');
}

/**
 * Renders the application message under the play button with specified content.
 *
 * @param {String} content
 * @param {Boolean} enabled
 */
function ui_render_application_message(content, enabled = true) {
    const text = document.getElementById('application_message');
    text.innerHTML = content;
    text.setAttribute('style', enabled ? '' : 'display: none');
}

/**
 * Renders a line that says which listening history the history based modes work from.
 *
 * @param {{imported: Object=, logged: Number}} summary
 */
function ui_render_history_summary({ imported, logged }) {
    const parts = [];
    if (imported)
        parts.push(
            `${imported.plays.toLocaleString()} plays imported, up to ${new Date(imported.until).toLocaleDateString()}`
        );
    parts.push(`${logged.toLocaleString()} plays logged by this browser`);
    document.getElementById('history_summary').innerText = parts.join(' · ');
}

/**
 * Renders the shuffled songs, along with their plays if a history lookup is given.
 *
 * @param {Array} songs
 * @param {Function=} get_plays
 */
function ui_render_shuffled_songs(songs, get_plays) {
    // Render the shuffled tracks into the results container
    document.getElementById('shuffle_results').innerHTML = songs
        .map((song, position) => {
            const { id, name, artists, image } = song;
            let plays = '';
            if (get_plays) {
                const { count, last } = get_plays(song);
                plays = count ? ` - Played ${count}x, last ${new Date(last).toLocaleDateString()}` : ' - Never played';
            }
            return `
                <div class="row mt-3">
                    <div track-id="${id}" class="song-element">
                        ${image ? `<img class="song-image" loading="lazy" src="${image}" />` : ''}
                        <p class="song-title">
                            #${position + 1} - ${escape_html(name)}
                            <br />
                            <strong class="song-subtitle">${escape_html(artists.join(', '))}${plays}</strong>
                        </p>
                        <div class="song-action-play"></div>
                    </div>
                </div>`;
        })
        .join('\n');

    // Show the shuffle results container
    document.getElementById('shuffle_results_container').setAttribute('style', '');
}
